import {
	type Deal,
	type Entry,
	extraOf,
	isGain,
	type Market,
	paidExtra,
	type Round,
	stageOf,
} from "./model";

/** So many forecasts that paid the most are shown for one round. */
const HIGHLIGHTED = 3;

/** The last `count` rounds whose buyers all have a final result, in the order they ended. */
export const paidRounds = (
	{ rounds }: Market,
	now: number,
	count: number,
): Round[] =>
	rounds
		.filter(
			(round) =>
				stageOf(round, now) === "done" &&
				round.isPaid &&
				round.deals.length > 0,
		)
		.sort((one, other) => one.end - other.end)
		.slice(-count);

export type Highlight = {
	entry: Entry;
	/** What came back for one copy, with the price in it. */
	back: number;
};

export type RoundPayout = {
	/** What the buyers got on top of their prices. Losses are not taken off. */
	extra: number;
	/** The height of the column: rounding is not a payment, so it is as low as a zero. */
	height: number;
	deals: readonly Deal[];
	paidExtra: number;
	/** The forecasts that paid the most for one copy, each once however many copies were bought. */
	highlights: Highlight[];
};

export function payoutOf(round: Round): RoundPayout {
	const { deals, entries } = round;
	const extra = extraOf(round);
	return {
		extra,
		height: isGain(extra) ? extra : 0,
		deals,
		paidExtra: deals.filter(paidExtra).length,
		highlights: entries
			.filter((entry) => entry.deals.length > 0 && isGain(-(entry.score ?? 0)))
			.sort((one, other) => (one.score ?? 0) - (other.score ?? 0))
			.slice(0, HIGHLIGHTED)
			.map((entry) => ({
				entry,
				back: entry.price * (1 - (entry.score ?? 0)),
			})),
	};
}
