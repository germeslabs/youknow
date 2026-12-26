import {
	callsOf,
	canBuy,
	type Entry,
	entryStage,
	isGain,
	type Round,
	SALE_ENDS,
} from "./model";

export type Call = {
	symbol: string;
	/** The chance that the coin rises, in percent. */
	chance: number;
	/** Null when the seller took no side. */
	isRight: boolean | null;
};

/**
 * What may be said about a forecast now. The calls of the seller are only in a result that is public: every other state
 * has no place for them, so a page cannot show them too early.
 */
export type ForecastState =
	| { kind: "sale"; closesIn: number }
	| { kind: "shut" }
	| { kind: "running" }
	| { kind: "counting" }
	/** The price comes back. */
	| { kind: "cancelled"; back: number }
	/** The seller never opened it, and pays for that. */
	| { kind: "unopened"; back: number }
	| {
			kind: "result";
			/** What came back for one copy, with the price in it. */
			back: number;
			/** What the seller paid on top of the price or earned from it, for one copy. */
			change: number;
			isPaidBySeller: boolean;
			calls: Call[];
	  };

export function forecastState(entry: Entry, now: number): ForecastState {
	const { round, price, probs } = entry;
	const score = entry.score ?? 0;
	switch (entryStage(entry, now)) {
		case "sale":
			return { kind: "sale", closesIn: round.start - SALE_ENDS - now };
		case "shut":
			return { kind: "shut" };
		case "run":
			return { kind: "running" };
		case "wait":
			return { kind: "counting" };
		case "void":
			return { kind: "cancelled", back: price };
		case "done": {
			const back = price * (1 - score);
			if (!probs) return { kind: "unopened", back };
			const calls = callsOf(entry);
			return {
				kind: "result",
				back,
				change: Math.abs(price * score),
				isPaidBySeller: isGain(-score),
				calls: round.assets.map(({ symbol }, i) => ({
					symbol,
					chance: probs[i] ?? 50,
					isRight: calls[i] ?? null,
				})),
			};
		}
	}
}

/** The forecasts that can be bought come first, then the cheaper ones. */
export const offersOf = ({ entries }: Round, now: number) =>
	[...entries].sort(
		(one, other) =>
			Number(canBuy(other, now)) - Number(canBuy(one, now)) ||
			one.price - other.price,
	);

const stateTexts = {
	shut: "Sales closed",
	running: "Sealed",
	counting: "Counting",
	cancelled: "Cancelled",
	unopened: "Finished",
	result: "Finished",
};

/** Whether copies are left, in a few words. */
export function availabilityOf(entry: Entry, now: number): string {
	const { kind } = forecastState(entry, now);
	if (kind !== "sale") return stateTexts[kind];
	if (!entry.isReady) return "Not for sale";
	const left = entry.maxCopies - entry.deals.length;
	return left > 0 ? `${left} of ${entry.maxCopies} left` : "Sold out";
}
