import type { SqliteDatabase } from "@youknow/shared/db";
import { z } from "zod";
import type { Forecasts } from "../ports/forecasts";

const hex = z.string().regex(/^0x[0-9a-f]+$/i);
const rowSchema = z.object({
  round_id: z.string().transform(BigInt),
  seller: hex.transform((value) => value as `0x${string}`),
  probs: z
    .string()
    .transform((text) => z.array(z.int().min(0).max(65_535)).parse(JSON.parse(text))),
  salt: hex.transform((value) => value as `0x${string}`),
});

export function createSqliteForecasts(db: SqliteDatabase): Forecasts {
  const select = db.prepare(
    `SELECT round_id, seller, probs, salt FROM envelopes
     WHERE chain_id = ? AND market = ? AND commit_hash = ?`,
  );
  return {
    find: ({ chainId, market }, commitHash) => {
      const row = select.get(chainId, market, commitHash.toLowerCase());
      if (!row) return undefined;
      try {
        const { round_id: roundId, ...rest } = rowSchema.parse(row);
        return { roundId, ...rest };
      } catch {
        // The original error could hold a part of the forecast.
        throw new Error("a stored forecast has a wrong format");
      }
    },
  };
}
