export type Failure = "not found" | "unusable" | "key rejected" | "unavailable";

/** For so long after a boundary the price server may simply not have its price yet. */
const TOO_RECENT_S = 5 * 60;

/** Whether the price may not exist at all. */
export function isMissing(failure: Failure, ageS: number): boolean {
  return failure === "unusable" || (failure === "not found" && ageS > TOO_RECENT_S);
}

/** The pause before the next question, by the table in docs/specs/worker.md, section 3. `ageS`: since the boundary. */
export function priceRetryMs(failure: Failure, ageS: number, failuresInRow: number): number {
  if (isMissing(failure, ageS)) return 5 * 60_000;
  if (failure === "key rejected") return 60_000;
  if (failure === "unavailable") return Math.min(3_000 * 2 ** (failuresInRow - 1), 60_000);
  return ageS <= 60 ? 3_000 : 15_000;
}
