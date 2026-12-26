import { belongsToEntry, type Envelope } from "@youknow/shared";
import type { Entry, Round } from "#/platform/chain/read-rounds";

/** An entry that can be revealed now. */
export type Unrevealed = { entry: Entry; round: Round };

export const revealDeadline = ({ settledAt, revealWindow }: Round) => settledAt + revealWindow;

/**
 * Why a stored forecast cannot be revealed for this entry, or nothing when it can. The contract accepts a copied hash, so
 * looking at the hash alone would publish somebody else's forecast.
 */
export function reasonToKeep(
  forecast: Omit<Envelope, "chainId" | "market"> | undefined,
  entry: Entry,
  round: Round,
): string | undefined {
  if (!forecast || !belongsToEntry(forecast, entry)) return "no matching forecast";
  if (forecast.probs.length !== round.assets.length) return "a wrong number of assets";
  return undefined;
}

/** Less than a quarter of the window is left: then a reveal goes before payments. */
export function isUrgent(round: Round, time: bigint): boolean {
  return (revealDeadline(round) - time) * 4n < round.revealWindow;
}

/** Half of the window has passed. */
export function isAtRisk(round: Round, time: bigint): boolean {
  return (time - round.settledAt) * 2n >= round.revealWindow;
}

/** Sold entries first, because only they can cost the seller collateral. Then the ones with the nearest deadline. */
export function byUrgency(a: Unrevealed, b: Unrevealed): number {
  const isSold = ({ entry }: Unrevealed) => Number(entry.sold > 0n);
  return isSold(b) - isSold(a) || Number(revealDeadline(a.round) - revealDeadline(b.round));
}
