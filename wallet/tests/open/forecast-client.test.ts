import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { MARKET_URL, parseReference } from "#/contracts/public";
import { createForecastCalls } from "#/market/service/forecast-client";
import { buyer, entry } from "../support/fakes";

const signature = `0x${"51".repeat(64)}1b` as const;
const signal = new AbortController().signal;
const ask = { entry: parseReference(entry), buyer };
const send = { ...ask, expiresAt: 1_800_000_240n, signature };
const proof = {
  roundId: "1",
  seller: `0x${"11".repeat(20)}`,
  probs: [6200, 4500],
  salt: `0x${"ab".repeat(32)}`,
  commitHash: `0x${"cd".repeat(32)}`,
};
/** The answers of `get-forecast.ts` of the site. */
const signAnswer = {
  state: "sign",
  summary: "UPSTREAM TEXT",
  entry,
  now: 1_800_000_000,
  message: "six lines",
  expiresAt: 1_800_000_240,
};
const waitAnswer = {
  state: "wait",
  summary: "UPSTREAM TEXT",
  entry,
  now: 1_800_000_000,
  opensAt: 1_800_000_100,
  retryAfterSeconds: 100,
};
const openAnswer = {
  state: "open",
  summary: "UPSTREAM TEXT",
  entry,
  now: 1_800_000_000,
  forecast: [{ asset: "ETH", probability: 6200, isUnsure: false }],
  proof,
};

type Answer = Record<string, unknown> | { refusal: { code: string; retryAfterSeconds?: number } };

/** Gives the answers in turn, and the last one again and again. */
function fakeMarket(...answers: Answer[]) {
  const calls: Record<string, unknown>[] = [];
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "youknow", version: "0.1.0" });
    server.registerTool("get_forecast", { inputSchema: z.looseObject({}) }, (args) => {
      calls.push(args);
      const answer = answers[Math.min(calls.length, answers.length) - 1] ?? {};
      const isRefusal = "refusal" in answer;
      const value = isRefusal
        ? { error: { message: "UPSTREAM TEXT", ...(answer.refusal as object) } }
        : answer;
      return {
        ...(isRefusal ? { isError: true } : { structuredContent: value }),
        content: [{ type: "text" as const, text: JSON.stringify(value) }],
      };
    });
    return server;
  });
  const fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const request = new Request(url, init);
    expect([request.url, request.redirect]).toEqual([MARKET_URL, "manual"]);
    return handler.fetch(request);
  });
  const sleep = vi.fn(async () => {});
  return { calls, fetch, sleep, ...createForecastCalls({ fetch, sleep }) };
}

describe("the message to sign", () => {
  it("asks with the entry and the buyer only and drops the text of the market", async () => {
    const market = fakeMarket(signAnswer);
    expect(await market.challengeForecast(ask, signal)).toEqual({
      ok: true,
      value: {
        state: "sign",
        challenge: { message: "six lines", expiresAt: 1_800_000_240n },
      },
    });
    expect(market.calls).toEqual([{ entry, buyer }]);
  });

  it("passes on a wait", async () => {
    expect(await fakeMarket(waitAnswer).challengeForecast(ask, signal)).toEqual({
      ok: true,
      value: { state: "wait", retryAfterSeconds: 100 },
    });
  });
});

describe("the forecast", () => {
  it("sends entry, buyer, time and signature, and gets the unchecked proof", async () => {
    const market = fakeMarket(openAnswer);
    expect(await market.openForecast(send, signal)).toEqual({ ok: true, value: proof });
    expect(market.calls).toEqual([{ entry, buyer, expiresAt: 1_800_000_240, signature }]);
  });

  it("asks again with the same signature when the answer was refused for a moment", async () => {
    const market = fakeMarket(
      { refusal: { code: "chain.behind", retryAfterSeconds: 5 } },
      openAnswer,
    );
    expect(await market.openForecast(send, signal)).toEqual({ ok: true, value: proof });
    expect(market.calls).toHaveLength(2);
    expect(market.sleep).toHaveBeenCalledWith(5000, signal);
    expect(market.calls[1]).toEqual(market.calls[0]);
  });
});

it.each([
  ["another entry", { ...openAnswer, entry: entry.replace(/7$/, "8") }],
  ["an extra field in the proof", { ...openAnswer, proof: { ...proof, note: "x" } }],
  ["no proof", { ...openAnswer, proof: undefined }],
  ["the answer of the other step", signAnswer],
  ["nothing", {}],
])("does not take an answer with %s", async (_, answer) => {
  expect(await fakeMarket(answer).openForecast(send, signal)).toEqual({
    ok: false,
    error: { code: "market_unavailable" },
  });
});

it.each([
  ["envelopes.not_bought", "not_bought"],
  ["envelopes.not_stored", "not_delivered"],
  ["envelopes.unknown_entry", "not_found"],
  ["envelopes.unknown_market", "not_found"],
])("translates %s and does not ask twice", async (code, expected) => {
  const market = fakeMarket({ refusal: { code } });
  const result = await market.challengeForecast(ask, signal);
  expect(result).toEqual({ ok: false, error: { code: expected } });
  expect(market.calls).toHaveLength(1);
});

it("reports a long wait instead of waiting", async () => {
  const market = fakeMarket({ refusal: { code: "requests.too_many", retryAfterSeconds: 60 } });
  expect(await market.challengeForecast(ask, signal)).toEqual({
    ok: false,
    error: { code: "rate_limited", retryAfterSeconds: 60 },
  });
  expect(market.calls).toHaveLength(1);
});

it("does not follow a redirect with a signature", async () => {
  const fetch = vi.fn(
    async () => new Response(null, { status: 307, headers: { location: "https://example.com" } }),
  );
  expect(
    await createForecastCalls({ fetch, sleep: async () => {} }).openForecast(send, signal),
  ).toEqual({
    ok: false,
    error: { code: "market_unavailable" },
  });
  for (const [url] of fetch.mock.calls as unknown as [string][])
    expect(String(url)).toBe(MARKET_URL);
});

it("stops when the caller has cancelled", async () => {
  const market = fakeMarket(signAnswer);
  const cancelled = AbortSignal.abort();
  expect(await market.challengeForecast(ask, cancelled)).toMatchObject({
    error: { code: "cancelled" },
  });
  expect(market.fetch).not.toHaveBeenCalled();
});

it("takes an address of the market in capital letters as the same entry", async () => {
  const upper = entry.replace(/0x[0-9a-f]+/, (address) => `0x${address.slice(2).toUpperCase()}`);
  expect(upper).not.toBe(entry);
  const market = fakeMarket({ ...openAnswer, entry: upper });
  expect(await market.openForecast(send, signal)).toEqual({ ok: true, value: proof });
});

it("says that the node is behind when it still is after the repeat", async () => {
  const market = fakeMarket({ refusal: { code: "chain.behind", retryAfterSeconds: 2 } });
  expect(await market.openForecast(send, signal)).toEqual({
    ok: false,
    error: { code: "chain_unavailable", retryAfterSeconds: 2 },
  });
  expect(market.calls).toHaveLength(2);
});

it("reports the limit of the server in front of the market", async () => {
  const fetch = async () => new Response(null, { status: 429, headers: { "retry-after": "30" } });
  const market = createForecastCalls({ fetch, sleep: async () => {} });
  expect(await market.openForecast(send, signal)).toEqual({
    ok: false,
    error: { code: "rate_limited", retryAfterSeconds: 30 },
  });
});

it("sends nothing more when the caller cancels before the repeat", async () => {
  const controller = new AbortController();
  const market = fakeMarket({ refusal: { code: "chain.behind", retryAfterSeconds: 1 } });
  market.sleep.mockImplementation(async () => controller.abort());
  expect(await market.openForecast(send, controller.signal)).toEqual({
    ok: false,
    error: { code: "cancelled" },
  });
  expect(market.calls).toHaveLength(1);
});

it("is cancelled, not broken, when the caller cancels during the call", async () => {
  const controller = new AbortController();
  const fetch = async () => {
    controller.abort();
    throw new Error("aborted");
  };
  const market = createForecastCalls({ fetch, sleep: async () => {} });
  expect(await market.openForecast(send, controller.signal)).toEqual({
    ok: false,
    error: { code: "cancelled" },
  });
});

it("gives up on a market that never answers", async () => {
  const fetch = vi.fn(
    (_: string | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  );
  const market = createForecastCalls({ fetch, timeoutMs: 20, sleep: async () => {} });
  expect(await market.challengeForecast(ask, signal)).toMatchObject({
    error: { code: "market_unavailable" },
  });
});
