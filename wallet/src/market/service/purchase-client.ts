import {
  type CallToolResult,
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { z } from "zod";
import {
  type ErrorCode,
  formatReference,
  hash32Schema,
  MARKET_URL,
  ok,
  positiveUsdcSchema,
  referenceSchema,
  refuse,
  type Result,
  type ToolOutput,
} from "#/contracts/public";
import type { MarketService } from "#/contracts/service";
import { createMarketClient } from "#/market/public/market-client";
import { type Fetch, restrictFetch } from "#/market/public/restricted-fetch";

type Hex = `0x${string}`;

/** 50 entries a page. More would be an endless answer. */
const MAX_PAGES = 20;
/** The market itself waits up to 20 seconds for the result of a payment. */
const CALL_TIMEOUT_MS = 30_000;

/** Codes from docs/specs/backend.md for an order that was not prepared. The text of the market is dropped. */
const knownCodes: ReadonlyMap<string, ErrorCode> = new Map([
  ["payments.sold_out", "not_for_sale"],
  ["payments.no_forecast", "not_for_sale"],
  ["payments.too_late", "order_expired"],
  ["payments.too_little_usdc", "insufficient_balance"],
  ["payments.order_in_progress", "operation_in_progress"],
  ["payments.unknown_entry", "not_found"],
  ["payments.unknown_market", "not_found"],
  ["payments.unknown_round", "not_found"],
  ["requests.too_many", "rate_limited"],
  ["chain.unavailable", "chain_unavailable"],
  ["chain.behind", "chain_unavailable"],
]);

const refusalFrame = z.object({ error: z.object({ code: z.string() }) });

/**
 * Only the fields that the service uses. The advice in `check` and `summary` is dropped here, and `typedData` stays
 * unknown until the validator has compared it field by field.
 */
const preparedSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("sign"),
    entry: referenceSchema,
    orderId: z.string().regex(/^[\w-]{1,100}$/),
    expiresAt: z.int().positive(),
    price: positiveUsdcSchema,
    typedData: z.record(z.string(), z.unknown()),
  }),
  z.object({ state: z.literal("done") }),
]);

const reportSchema = z.object({
  state: z.enum(["queued", "sent", "done", "failed"]),
  entry: referenceSchema.nullish(),
  txHash: hash32Schema.nullish(),
});

export type PurchaseClient = Pick<MarketService, "readListing" | "prepareBuy" | "submitBuy">;

/** The calls of the market that a purchase needs. The address is fixed, and nothing here knows a credential of Coinbase. */
export function createPurchaseClient({
  fetch: send = globalThis.fetch,
  timeoutMs = CALL_TIMEOUT_MS,
}: { fetch?: Fetch; timeoutMs?: number } = {}): PurchaseClient {
  async function call(
    input: Record<string, string>,
    cancelled: AbortSignal,
  ): Promise<Result<CallToolResult>> {
    if (cancelled.aborted) return refuse("cancelled");
    const signal = AbortSignal.any([cancelled, AbortSignal.timeout(timeoutMs)]);
    const { fetch, failure } = restrictFetch(send, signal);
    const client = new Client(
      { name: "youknow-wallet", version: "0.0.0" },
      { versionNegotiation: { mode: "auto" } },
    );
    const options = { signal, timeout: timeoutMs };
    try {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(MARKET_URL), { fetch }),
        options,
      );
      return ok(await client.callTool({ name: "prepare_buy", arguments: input }, options));
    } catch {
      // The error can quote the request, which has a signature, so only what we know ourselves is used.
      if (cancelled.aborted) return refuse("cancelled");
      return { ok: false, error: failure() ?? refuse("market_unavailable").error };
    } finally {
      await client.close().catch(() => {});
    }
  }

  const reads = createMarketClient({ fetch: send, timeoutMs });

  return {
    readListing: async ({ entry, round }, signal) => {
      const wanted = formatReference(entry);
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page++) {
        const answer: Result<ToolOutput<"get_round">> = await reads.get_round(
          { round: formatReference(round), ...(cursor !== null && { cursor }) },
          signal,
        );
        if (!answer.ok) return answer;
        const found = answer.value.entries.find((row) => row.entry.toLowerCase() === wanted);
        if (found) {
          const { seller, commitHash, envelopeReady } = found;
          return ok({
            round: answer.value.round,
            entry: found.entry,
            seller,
            commitHash,
            envelopeReady,
          });
        }
        cursor = answer.value.nextCursor;
        if (cursor === null) return refuse("not_found");
      }
      return refuse("market_unavailable");
    },

    prepareBuy: async ({ entry, buyer }, signal) => {
      const answer = await call({ entry: formatReference(entry), buyer }, signal);
      if (!answer.ok) return answer;
      if (answer.value.isError) return refuse(readRefusal(answer.value));
      const prepared = preparedSchema.safeParse(answer.value.structuredContent);
      if (!prepared.success) return refuse("market_unavailable");
      if (prepared.data.state === "done") return ok({ state: "done" });
      const { orderId, expiresAt, price, entry: quoted, typedData } = prepared.data;
      return ok({
        state: "sign",
        quote: {
          orderId,
          expiresAt: BigInt(expiresAt),
          price: BigInt(price),
          entry: quoted,
          typedData,
        },
      });
    },

    submitBuy: async ({ orderId, signature }, signal) => {
      const answer = await call({ orderId, signature }, signal);
      // The market may have the signature in every one of these cases, also when it answers with a refusal.
      if (!answer.ok || answer.value.isError) return refuse("pending_verification");
      const report = reportSchema.safeParse(answer.value.structuredContent);
      if (!report.success) return refuse("pending_verification");
      const { state, entry, txHash } = report.data;
      return ok({
        state,
        entry: entry ?? undefined,
        txHash: (txHash ?? undefined) as Hex | undefined,
      });
    },
  };
}

function readRefusal({ content }: CallToolResult): ErrorCode {
  const [first] = content;
  try {
    const frame = refusalFrame.parse(JSON.parse(first?.type === "text" ? first.text : ""));
    return knownCodes.get(frame.error.code) ?? "market_unavailable";
  } catch {
    return "market_unavailable";
  }
}
