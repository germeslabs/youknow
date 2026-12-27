import { setTimeout as pause } from "node:timers/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";
import { type ErrorCode, MARKET_URL, ok, refuse, type Result } from "#/contracts/public";
import { type Fetch, restrictFetch } from "#/market/public/restricted-fetch";

const CALL_TIMEOUT_MS = 20_000;
/** A longer wait is reported to the caller instead. */
const LONGEST_WAIT_SECONDS = 5;

export type MarketOptions = {
  fetch?: Fetch;
  timeoutMs?: number;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<unknown>;
};
type Codes = ReadonlyMap<string, ErrorCode>;

/** Codes that any tool of the market can answer with, from docs/specs/backend.md. */
const commonCodes: Codes = new Map([
  ["requests.too_many", "rate_limited"],
  ["chain.unavailable", "chain_unavailable"],
  ["chain.behind", "chain_unavailable"],
]);

const errorFrame = z.object({
  error: z.object({
    code: z.string(),
    retryAfterSeconds: z.int().positive().max(86_400).optional().catch(undefined),
  }),
});

function readRefusal(content: unknown, codes: Codes) {
  const parsed = z.tuple([z.object({ text: z.string() })]).safeParse(content);
  if (!parsed.success) return refuse("market_unavailable");
  try {
    const { error } = errorFrame.parse(JSON.parse(parsed.data[0].text));
    const code = codes.get(error.code) ?? commonCodes.get(error.code) ?? "market_unavailable";
    return refuse(code, error.retryAfterSeconds);
  } catch {
    return refuse("market_unavailable");
  }
}

/**
 * One private tool of the market, with the network rules of the public reads. The answer is not checked. No text of the
 * market, of an error or of the arguments gets out: they can hold a signature or a forecast.
 */
export async function callMarket(
  tool: { name: string; args: Record<string, unknown>; codes: Codes },
  cancelled: AbortSignal,
  { fetch: send = globalThis.fetch, timeoutMs: timeout = CALL_TIMEOUT_MS }: MarketOptions,
): Promise<Result<unknown>> {
  if (cancelled.aborted) return refuse("cancelled");
  // One limit for connecting and calling together.
  const signal = AbortSignal.any([cancelled, AbortSignal.timeout(timeout)]);
  const { fetch, failure } = restrictFetch(send, signal);
  const client = new Client(
    { name: "youknow-wallet", version: "0.0.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(MARKET_URL), { fetch }), {
      signal,
      timeout,
    });
    const answer = await client.callTool(
      { name: tool.name, arguments: tool.args },
      { signal, timeout },
    );
    return answer.isError ? readRefusal(answer.content, tool.codes) : ok(answer.structuredContent);
  } catch {
    if (cancelled.aborted) return refuse("cancelled");
    return { ok: false, error: failure() ?? refuse("market_unavailable").error };
  } finally {
    await client.close().catch(() => {});
  }
}

/** Repeats a refused call once, after a second or the short time that the market asks for. Only for a call that is safe to repeat. */
export async function withRepeat<Value>(
  call: () => Promise<Result<Value>>,
  signal: AbortSignal,
  {
    sleep = (milliseconds, stop) => pause(milliseconds, undefined, { signal: stop }),
  }: MarketOptions,
): Promise<Result<Value>> {
  const first = await call();
  if (first.ok) return first;
  const { code, retryAfterSeconds = 1 } = first.error;
  const isTemporary =
    code === "market_unavailable" || code === "chain_unavailable" || code === "rate_limited";
  if (!isTemporary || retryAfterSeconds > LONGEST_WAIT_SECONDS) return first;
  await sleep(retryAfterSeconds * 1000, signal).catch(() => {});
  return signal.aborted ? refuse("cancelled") : call();
}
