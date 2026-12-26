/** The price of every coin during a round, in dollars, one point for each `step` seconds from its start. */
export type PriceSeries = {
	step: number;
	/** By the symbol of the coin. The last point is the newest price, also when a whole step has not passed yet. */
	prices: Record<string, number[]>;
	/** The time of the newest price, in seconds since the start. */
	seconds: number;
};

/** So many points are enough for a smooth line. */
const POINTS = 60;

/** Thins prices of every second out to a line. The coins stop at the same second, so their lines have one time scale. */
export function toSeries(
	bySecond: Readonly<Record<string, readonly number[]>>,
	duration: number,
): PriceSeries {
	const step = Math.max(1, Math.round(duration / POINTS));
	const known = Math.min(
		...Object.values(bySecond).map(({ length }) => length),
	);
	const last = Math.min(known - 1, duration);
	const prices = Object.fromEntries(
		Object.entries(bySecond).map(([symbol, values]) => [
			symbol,
			values
				.slice(0, last + 1)
				.filter((_, second) => second % step === 0 || second === last),
		]),
	);
	return { step, prices, seconds: Math.max(0, last) };
}
