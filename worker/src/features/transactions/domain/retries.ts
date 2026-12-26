const FIRST_DELAY_MS = 5_000;
const LONGEST_DELAY_MS = 5 * 60_000;
const LONGEST_URGENT_DELAY_MS = 15_000;

/** How long to leave an action alone after `failures` in a row. */
export function retryDelay(failures: number, urgent: boolean): number {
  const longest = urgent ? LONGEST_URGENT_DELAY_MS : LONGEST_DELAY_MS;
  return Math.min(FIRST_DELAY_MS * 2 ** (failures - 1), longest);
}
