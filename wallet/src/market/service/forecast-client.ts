import { z } from "zod";
import {
  type ErrorCode,
  formatReference,
  ok,
  type Reference,
  refuse,
  type Result,
  unixSecondsSchema,
} from "#/contracts/public";
import type { MarketService } from "#/contracts/service";
import { callMarket, type MarketOptions, withRepeat } from "./call-market";

const codes: ReadonlyMap<string, ErrorCode> = new Map([
  ["envelopes.unknown_market", "not_found"],
  ["envelopes.unknown_entry", "not_found"],
  ["envelopes.not_bought", "not_bought"],
  // Not a failure for a moment: each repeat would ask the owner again for nothing.
  ["envelopes.not_stored", "not_delivered"],
]);

/** Everything else in an answer, such as `summary` and the prepared `forecast`, is dropped here. */
const challengeSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("sign"),
    entry: z.string(),
    message: z.string().max(1000),
    expiresAt: unixSecondsSchema,
  }),
  z.object({
    state: z.literal("wait"),
    entry: z.string(),
    retryAfterSeconds: z.int().positive(),
  }),
]);

/** The proof itself is strict: `verifyForecast` has to see all that there is. */
const openSchema = z.object({
  state: z.literal("open"),
  entry: z.string(),
  proof: z.strictObject({
    roundId: z.string(),
    seller: z.string(),
    probs: z.array(z.number()),
    salt: z.string(),
    commitHash: z.string(),
  }),
});

type ForecastCalls = Pick<MarketService, "challengeForecast" | "openForecast">;

/** The two steps of `get_forecast` on the market. Both only read, so a lost answer may be asked for again. */
export function createForecastCalls(options: MarketOptions = {}): ForecastCalls {
  async function getForecast<Answer extends { entry: string }>(
    schema: z.ZodType<Answer>,
    { entry, ...fields }: { entry: Reference } & Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<Result<Answer>> {
    const args = { entry: formatReference(entry), ...fields };
    return withRepeat(
      async () => {
        const answer = await callMarket({ name: "get_forecast", args, codes }, signal, options);
        if (!answer.ok) return answer;
        const parsed = schema.safeParse(answer.value);
        return parsed.success && parsed.data.entry.toLowerCase() === args.entry
          ? ok(parsed.data)
          : refuse("market_unavailable");
      },
      signal,
      options,
    );
  }

  return {
    challengeForecast: async ({ entry, buyer }, signal) => {
      const answer = await getForecast(challengeSchema, { entry, buyer }, signal);
      if (!answer.ok) return answer;
      if (answer.value.state === "wait")
        return ok({ state: "wait", retryAfterSeconds: answer.value.retryAfterSeconds });
      const { message, expiresAt } = answer.value;
      return ok({ state: "sign", challenge: { message, expiresAt: BigInt(expiresAt) } });
    },
    openForecast: async ({ entry, buyer, expiresAt, signature }, signal) => {
      const request = { entry, buyer, expiresAt: Number(expiresAt), signature };
      const answer = await getForecast(openSchema, request, signal);
      return answer.ok ? ok(answer.value.proof) : answer;
    },
  };
}
