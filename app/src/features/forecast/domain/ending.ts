import {
	type EntryState,
	type RoundPhase,
	UNREVEALED_SCORE,
} from "@youknow/shared";
import {
	buyerReturn,
	CENT,
	depositFor,
	type ScoredCall,
	scoreOf,
	sellerShare,
} from "./money";
import { countRight } from "./sale";

/** After this many seconds the page says what it waits for. */
const PATIENCE = 10 * 60;

/** What the chain says about a forecast. Times are seconds since 1970, `now` is the time of the latest block. */
export type DealFacts = {
	phase: RoundPhase;
	entry: EntryState;
	now: number;
	end: number;
	settledAt: number | null;
	/** Null until the forecast is opened for everybody and the prices are known. */
	calls: readonly ScoredCall[] | null;
};

export type Waiting = "counting" | "waitingForSeller" | "noPrice";
export type BuyerEnding =
	| Waiting
	| "wrong"
	| "mixed"
	| "right"
	| "noOpinion"
	| "neverOpened"
	| "cancelled";
export type SellerEnding =
	| Waiting
	| "earned"
	| "lost"
	| "even"
	| "neverOpened"
	| "nobodyBought"
	| "cancelled";

/** The part of the ending that is the same for both sides. Null before the round is over. */
function commonEnding(
	facts: DealFacts,
): Waiting | "cancelled" | "neverOpened" | "scored" | null {
	const { phase, entry, now, end, settledAt } = facts;
	if (phase === "open" || phase === "live") return null;
	if (phase === "voided" || entry === "voided") return "cancelled";
	if (phase === "awaiting")
		return now - end > PATIENCE ? "noPrice" : "counting";
	if (entry === "revealed") return facts.calls?.length ? "scored" : "counting";
	if (entry === "unrevealed" || phase === "closed") return "neverOpened";
	return now - (settledAt ?? now) > PATIENCE ? "waitingForSeller" : "counting";
}

/** How a deal ended for each buyer: docs/specs/site.md, section 4. */
export function buyerEnding(facts: DealFacts): BuyerEnding | null {
	const ending = commonEnding(facts);
	if (ending !== "scored") return ending;
	const { right, total } = countRight(facts.calls ?? []);
	if (total === 0) return "noOpinion";
	if (right === 0) return "wrong";
	return right === total ? "right" : "mixed";
}

/** How it ended for the seller. The money decides, not the number of right calls: section 5. */
export function sellerEnding(
	facts: DealFacts,
	price: bigint,
	sold: number,
): SellerEnding | null {
	const ending = commonEnding(facts);
	if (ending !== "scored" && ending !== "neverOpened") return ending;
	if (sold === 0) return "nobodyBought";
	if (ending === "neverOpened") return ending;
	const gain = sellerGain(facts, price, sold);
	if (isUnderCent(gain)) return "even";
	return gain > 0n ? "earned" : "lost";
}

/** Less than a cent is shown as nothing. */
export function isUnderCent(units: bigint): boolean {
	return units > -CENT && units < CENT;
}

/** Zero while there is no result and in a cancelled round: everybody keeps their own money. */
function finalScore(facts: DealFacts): bigint {
	const ending = commonEnding(facts);
	if (ending === "neverOpened") return UNREVEALED_SCORE;
	return ending === "scored" ? scoreOf(facts.calls ?? []) : 0n;
}

/** What one copy brings back to its buyer. */
export function buyerPayout(facts: DealFacts, price: bigint): bigint {
	return buyerReturn(price, finalScore(facts));
}

/** What the seller won or lost with all sold copies. */
export function sellerGain(
	facts: DealFacts,
	price: bigint,
	sold: number,
): bigint {
	return sellerShare(price, finalScore(facts)) * BigInt(sold);
}

/** What comes back to the seller: the deposit with the win or without the loss. */
export function sellerPayout(
	facts: DealFacts,
	price: bigint,
	{ sold, copies }: { sold: number; copies: number },
): bigint {
	return depositFor(price, copies) + sellerGain(facts, price, sold);
}
