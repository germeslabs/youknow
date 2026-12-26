import { EntryStatus, RoundStatus } from "@youknow/shared";
import type { Entry, Round } from "#/platform/chain/read-rounds";

export type Unrevealed = { entry: Entry; round: Round };

export const revealDeadline = ({ settledAt, revealWindow }: Round) => settledAt + revealWindow;

/** Never before the settlement: the call holds the forecast, and the node sees it. */
export function canReveal({ entry, round }: Unrevealed, time: bigint): boolean {
  return (
    entry.status === EntryStatus.Committed &&
    round.status === RoundStatus.Settled &&
    time < revealDeadline(round)
  );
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
