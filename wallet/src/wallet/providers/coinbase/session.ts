import { z } from "zod";
import type { ErrorCode } from "#/contracts/public";
import type { CdpConnection } from "#/contracts/service";
import { type CdpFailure, done, failed, type Outcome } from "./outcome";
import { hasKnownShape, type Tool, type ToolArguments, type ToolShapes } from "./tools";

const PROTOCOL = "2024-11-05";
const CLI_VERSION = "2.0.182";

/** Calls go one after another. */
export type CdpSession<Name extends Tool> = {
  call: <One extends Name>(tool: One, input: ToolArguments[One]) => Promise<Outcome<unknown>>;
};

const answerSchema = z.union([
  z.strictObject({ jsonrpc: z.literal("2.0"), id: z.int(), result: z.unknown() }),
  z.strictObject({ jsonrpc: z.literal("2.0"), id: z.int(), error: z.unknown() }),
]);
const helloSchema = z.strictObject({
  protocolVersion: z.literal(PROTOCOL),
  serverInfo: z.strictObject({ name: z.literal("cdp"), version: z.literal(CLI_VERSION) }),
  capabilities: z.strictObject({ tools: z.strictObject({}) }),
});
const toolResultSchema = z.strictObject({
  content: z.tuple([z.strictObject({ type: z.literal("text"), text: z.string() })]),
  isError: z.boolean(),
});

/** Makes sure that this is the CLI we know, before it gets the first real question. */
export async function openSession<Name extends Tool>(
  { exchange }: Pick<CdpConnection, "exchange">,
  tools: ToolShapes<Name>,
  signal: AbortSignal,
): Promise<Outcome<CdpSession<Name>>> {
  let lastId = 0;

  async function send(message: Record<string, unknown>): Promise<Outcome<unknown>> {
    const answer = await exchange(message);
    return answer.ok ? done(answer.value) : failed(readHostRefusal(answer.error.code));
  }

  async function request(method: string, params: object): Promise<Outcome<unknown>> {
    const id = ++lastId;
    const answer = await orCancelled(send({ jsonrpc: "2.0", id, method, params }), signal);
    if (!answer.ok) return answer;
    const message = answerSchema.safeParse(answer.value);
    if (!message.success || message.data.id !== id) return failed("malformed");
    return "result" in message.data ? done(message.data.result) : failed("request_failed");
  }

  const hello = await request("initialize", {
    protocolVersion: PROTOCOL,
    capabilities: {},
    clientInfo: { name: "youknow-wallet", version: "1" },
  });
  if (!hello.ok) return hello;
  if (!helloSchema.safeParse(hello.value).success) return failed("unknown_shape");
  const noted = await orCancelled(
    send({ jsonrpc: "2.0", method: "notifications/initialized" }),
    signal,
  );
  if (!noted.ok) return noted;

  const list = await request("tools/list", {});
  if (!list.ok) return list;
  if (!hasKnownShape(list.value, tools)) return failed("unknown_shape");

  return done({
    call: async (name, input) => {
      const answer = await request("tools/call", { name, arguments: input });
      return answer.ok ? readToolResult(answer.value) : answer;
    },
  });
}

function readToolResult(value: unknown): Outcome<unknown> {
  const result = toolResultSchema.safeParse(value);
  if (!result.success) return failed("unknown_shape");
  const [{ text }] = result.data.content;
  if (result.data.isError) return failed(readRefusal(text));
  const content = parseJson(text);
  return content === undefined ? failed("malformed") : done(content);
}

/** The host ends a signing process when its approval ends. Anything else means that there is no CLI any more. */
function readHostRefusal(code: ErrorCode): CdpFailure {
  if (code === "consent_expired") return "expired";
  return code === "cancelled" ? "cancelled" : "disconnected";
}

/** Only the status and one known type of error are used. The rest is a text of Coinbase and stays here. */
function readRefusal(text: string): CdpFailure {
  const [, status, type] = /^HTTP (\d{3}): (?:([a-z_]+) — )?/.exec(text) ?? [];
  if (type === "policy_violation") return "policy_refused";
  if (status === "401" || status === "403") return "key_refused";
  if (status === "404") return "not_found";
  return status === "429" ? "rate_limited" : "request_failed";
}

/** The caller closes the connection after this, and that stops the process. */
export function orCancelled<Value>(
  work: Promise<Outcome<Value>>,
  signal: AbortSignal,
): Promise<Outcome<Value>> {
  if (signal.aborted) return Promise.resolve(failed("cancelled"));
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(failed("cancelled"));
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
