import type { PriceSeries } from "#/features/prices";
import type { RoundPhase } from "#/features/rounds";
import { type Round, sum } from "./model";

/** What happens in a round, by the clock of the market, and the seconds until its next step. */
export function roundClock(
	round: Round,
	now: number,
): { phase: RoundPhase; seconds: number } {
	if (now < round.start)
		return { phase: "waiting", seconds: round.start - now };
	if (now < round.end) return { phase: "running", seconds: round.end - now };
	return {
		phase: round.isSettled && round.isPaid ? "done" : "counting",
		seconds: 0,
	};
}

/** The move of a coin in percent. Null while there is no price: that is not a price that stands still. */
export function changeOf(
	round: Round,
	series: PriceSeries | undefined,
	symbol: string,
): number | null {
	const settled = round.assets.find((asset) => asset.symbol === symbol);
	const prices = series?.prices[symbol];
	const [from, to] =
		settled?.startPrice && settled.endPrice
			? [settled.startPrice, settled.endPrice]
			: [prices?.[0], prices?.at(-1)];
	return from && to ? (to / from - 1) * 100 : null;
}

export const figuresOf = ({ deals }: Round) => ({
	bought: deals.length,
	sellers: new Set(deals.map(({ entry }) => entry.seller)).size,
	paid: sum(deals, ({ price }) => price),
});
