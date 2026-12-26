import { setTimeout as sleep } from "node:timers/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import {
  MARKET_URL,
  type MarketClient,
  refuse,
  type Result,
  type ToolInput,
  type ToolOutput,
} from "#/contracts/public";
import { type PublicTool, readResult } from "./read-result";
import { type Fetch, restrictFetch } from "./restricted-fetch";

/** For the whole call with its repeat: agent clients give up after about a minute. */
const CALL_TIMEOUT_MS = 20_000;
/** A longer wait is reported to the agent instead, which can do something else meanwhile. */
const LONGEST_WAIT_SECONDS = 5;

type Options = { fetch?: Fetch; timeoutMs?: number };

/** Reads the public part of the market. It holds no session, so a call never depends on the one before. */
export function createMarketClient({
  fetch: send = globalThis.fetch,
  timeoutMs = CALL_TIMEOUT_MS,
}: Options = {}): MarketClient {
  async function callOnce<Name extends PublicTool>(
    name: Name,
    input: ToolInput<Name>,
    signal: AbortSignal,
  ): Promise<Result<ToolOutput<Name>>> {
    const { fetch, failure } = restrictFetch(send, signal);
    const client = new Client(
      { name: "youknow-wallet", version: "0.0.0" },
      { versionNegotiation: { mode: "auto" } },
    );
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(MARKET_URL), { fetch }), {
        signal,
        timeout: timeoutMs,
      });
      const result = await client.callTool(
        { name, arguments: input },
        { signal, timeout: timeoutMs },
      );
      return readResult(name, result);
    } catch {
      // The error can quote the market or the network, so only what we know ourselves is used.
      return { ok: false, error: failure() ?? refuse("market_unavailable").error };
    } finally {
      await client.close().catch(() => {});
    }
  }

  /** Repeats a refused read once, if the market says how soon and the wait is short. */
  async function call<Name extends PublicTool>(
    name: Name,
    input: ToolInput<Name>,
    cancelled: AbortSignal,
  ): Promise<Result<ToolOutput<Name>>> {
    if (cancelled.aborted) return refuse("cancelled");
    const signal = AbortSignal.any([cancelled, AbortSignal.timeout(timeoutMs)]);
    let result = await callOnce(name, input, signal);
    const wait = result.ok ? undefined : result.error.retryAfterSeconds;
    if (wait !== undefined && wait <= LONGEST_WAIT_SECONDS) {
      const waited = await sleep(wait * 1000, true, { signal }).catch(() => false);
      if (waited) result = await callOnce(name, input, signal);
    }
    return !result.ok && cancelled.aborted ? refuse("cancelled") : result;
  }

  return {
    get_rules: (input, signal) => call("get_rules", input, signal),
    list_rounds: (input, signal) => call("list_rounds", input, signal),
    get_round: async (input, signal) => {
      const result = await call("get_round", input, signal);
      // An address is the same in any letter case.
      const isAsked = result.ok && result.value.round.toLowerCase() === input.round.toLowerCase();
      return !result.ok || isAsked ? result : refuse("market_unavailable");
    },
  };
}
