import { type Market, type Round, stageOf, sum } from "./model";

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

/** What the sellers of a round earned on right forecasts, in USDC. */
export const earnedOf = ({ deals }: Round) =>
	sum(deals, ({ gain }) => Math.max(0, -gain));
