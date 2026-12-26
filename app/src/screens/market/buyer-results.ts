import {
	type Account,
	bySeller,
	type Deal,
	type Market,
	sum,
	type Totals,
	totalsOf,
} from "./model";

/** Fewer deals say little about how often a seller pays extra. */
const MIN_DEALS = 10;
/** So many deals without our own agents are enough to show their number apart. */
const MIN_OUTSIDE = 30;
/** So many purchases are listed in the card of a buyer. */
const LISTED = 3;

/** Purchases with a final result, and what they came to. */
export type Results = Totals & {
	paid: number;
	back: number;
	/** Null without finished purchases: nothing to divide by. */
	average: number | null;
	/**
	 * What a deal brought back for every 1 USDC paid. Every deal counts the same: a few test deals cost twenty times
	 * more than the rest, and the sums would mostly be about them. Null without finished purchases.
	 */
	ratio: number | null;
};

const isClosed = ({ back }: Deal) => back !== null;

/** Purchases that wait for their result are left out. */
export function resultsOf(deals: readonly Deal[]): Results {
	const closed = deals.filter(isClosed);
	const totals = totalsOf(closed);
	const paid = sum(closed, ({ price }) => price);
	const back = sum(closed, (deal) => deal.back ?? 0);
	const priced = closed.filter(({ price }) => price > 0);
	return {
		...totals,
		paid,
		back,
		average: totals.deals ? totals.gain / totals.deals : null,
		ratio: priced.length
			? sum(priced, ({ price, back }) => (back ?? 0) / price) / priced.length
			: null,
	};
}

/** What the purchases brought in each round, by the end of the round. */
export const resultByRound = (
	rounds: Market["rounds"],
	deals: readonly Deal[],
) => {
	const chosen = new Set(deals.filter(isClosed));
	return rounds
		.map((round) => ({
			round,
			closed: round.deals.filter((deal) => chosen.has(deal)),
		}))
		.filter(({ closed }) => closed.length > 0)
		.sort((one, other) => one.round.end - other.round.end)
		.map(({ round, closed }) => ({ round, gain: totalsOf(closed).gain }));
};

/** The sellers that paid extra most often, whatever the sums were. */
export const generousSellers = ({ closed }: Market) =>
	bySeller(closed)
		.filter(({ deals }) => deals >= MIN_DEALS)
		.sort(
			(one, other) =>
				other.extra / other.deals - one.extra / one.deals ||
				other.deals - one.deals,
		);

/** The results of deals where neither side is ours. Undefined while there are too few of them. */
export function outsideResults({
	closed,
	accounts,
}: Market): Results | undefined {
	const isOurs = (address: string) => accounts.get(address)?.isOurs ?? false;
	const outside = closed.filter(
		({ buyer, entry }) => !isOurs(buyer) && !isOurs(entry.seller),
	);
	return outside.length >= MIN_OUTSIDE ? resultsOf(outside) : undefined;
}

/** All buyers, the one with the best result first. */
export const rankedBuyers = ({ buyers }: Market) =>
	buyers
		.map((buyer) => ({ buyer, results: resultsOf(buyer.bought) }))
		.sort((one, other) => other.results.gain - one.results.gain);

/** What the card of one buyer shows. */
export function buyerHistory({ bought }: Account) {
	const newest = [...bought].sort((one, other) => other.time - one.time);
	const closed = newest.filter(isClosed);
	return {
		results: resultsOf(closed),
		sellers: bySeller(closed).sort(
			(one, other) => other.deals - one.deals || other.gain - one.gain,
		),
		waiting: newest.length - closed.length,
		/** The newest finished purchases, or the waiting ones while nothing is finished. */
		latest: (closed.length ? closed : newest).slice(0, LISTED),
	};
}
