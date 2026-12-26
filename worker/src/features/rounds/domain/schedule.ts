const HOUR_S = 3_600n;
/** With less time than this, sellers and buyers would hardly notice the round. */
const SHORTEST_LEAD_S = 600n;

/**
 * The start of the next round of the hourly series, or nothing when there is nothing to open. `isTaken`: whether a round
 * of the series with this start exists on any deployment. Times are seconds since 1970.
 */
export function nextSeriesStart(
  now: bigint,
  lastStart: bigint,
  isTaken: (start: bigint) => boolean,
): bigint | undefined {
  const nextHour = (now / HOUR_S + 1n) * HOUR_S;
  // Checked before the time that is left: otherwise two rounds would be open for the last minutes of every hour.
  if (isTaken(nextHour)) return undefined;
  const start = nextHour - now < SHORTEST_LEAD_S ? nextHour + HOUR_S : nextHour;
  return start > lastStart || isTaken(start) ? undefined : start;
}
