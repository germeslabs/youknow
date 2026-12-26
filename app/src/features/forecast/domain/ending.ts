import {
	type EntryState,
	type RoundPhase,
	UNREVEALED_SCORE,
} from "@youknow/shared";
import { countRight } from "./answers";
import {
	buyerReturn,
	CENT,
	type ScoredCall,
	scoreOf,
	sellerShare,
} from "./money";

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
/** How a forecast ended for each buyer, and so for everybody who looks at it. */
export type Ending =
	| Waiting
	| "wrong"
	| "mixed"
	| "right"
	| "noOpinion"
	| "neverOpened"
	| "cancelled";
/** Null before the round is over. "Scored" when the forecast was opened and has a result. */
function stateOf(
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

/** docs/specs/site.md, section 4. */
export function endingOf(facts: DealFacts): Ending | null {
	const state = stateOf(facts);
	if (state !== "scored") return state;
	const { right, total } = countRight(facts.calls ?? []);
	if (total === 0) return "noOpinion";
	if (right === 0) return "wrong";
	return right === total ? "right" : "mixed";
}

/** Less than a cent is shown as nothing. */
export function isUnderCent(units: bigint): boolean {
	return units > -CENT && units < CENT;
}

/** Zero while there is no result and in a cancelled round: everybody keeps their own money. */
function finalScore(facts: DealFacts): bigint {
	const ending = stateOf(facts);
	if (ending === "neverOpened") return UNREVEALED_SCORE;
	return ending === "scored" ? scoreOf(facts.calls ?? []) : 0n;
}

/** What one copy brings back to its buyer. */
export function buyerPayout(facts: DealFacts, price: bigint): bigint {
	return buyerReturn(price, finalScore(facts));
}

/** What the seller won or lost with one copy. */
export function sellerGain(facts: DealFacts, price: bigint): bigint {
	return sellerShare(price, finalScore(facts));
}
