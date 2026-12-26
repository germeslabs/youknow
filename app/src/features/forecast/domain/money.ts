import {
	assetScore,
	COLLATERAL_DEN,
	COLLATERAL_NUM,
	MAX_PROBABILITY,
	SCORE_SCALE,
	UNREVEALED_SCORE,
} from "@youknow/shared";

/** Amounts are USDC base units, as in the contract: 1 USDC is 1,000,000. */
const USDC = 1_000_000n;
export const CENT = USDC / 100n;

/** What the seller said about one coin, in basis points for "ends higher", and what happened. */
export type ScoredCall = { probability: number; endedHigher: boolean };

/** The mean over the coins, cut toward zero as in the contract. */
export function scoreOf(calls: readonly ScoredCall[]): bigint {
	const sum = calls.reduce(
		(total, call) => total + assetScore(call.probability, call.endedHigher),
		0n,
	);
	return sum / BigInt(calls.length);
}

/** What the seller gets for one copy, negative after a miss. Rounded down also below zero: section 4 of contract.md. */
export function sellerShare(price: bigint, score: bigint): bigint {
	const product = price * score;
	const share = product / SCORE_SCALE;
	return product % SCORE_SCALE < 0n ? share - 1n : share;
}

/** What comes back to the buyer of one copy. The buyer gets the rest, so nothing is lost by rounding. */
export function buyerReturn(price: bigint, score: bigint): bigint {
	return price - sellerShare(price, score);
}

/** The limits of what one copy can bring back. */
export function returnLimits(price: bigint) {
	return {
		least: buyerReturn(price, assetScore(MAX_PROBABILITY, true)),
		afterMiss: buyerReturn(price, assetScore(MAX_PROBABILITY, false)),
		neverOpened: buyerReturn(price, UNREVEALED_SCORE),
	};
}

export function depositFor(price: bigint, copies: number): bigint {
	return (price * COLLATERAL_NUM * BigInt(copies)) / COLLATERAL_DEN;
}

export function usdc(whole: number): bigint {
	return BigInt(whole) * USDC;
}

const abs = (units: bigint) => (units < 0n ? -units : units);

/**
 * Two decimals without a sign, for results. Half a cent goes to the even cent: then the two parts of a price in
 * whole USDC still add up on the screen.
 */
export function formatUsdc(units: bigint): string {
	const amount = abs(units);
	const rest = (amount % CENT) * 2n;
	const cents = amount / CENT;
	const up = rest > CENT || (rest === CENT && cents % 2n === 1n);
	const digits = String(up ? cents + 1n : cents).padStart(3, "0");
	return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** Every digit that matters, for what a person pays or puts in. An agent may ask for 0.005 USDC. */
export function formatExactUsdc(units: bigint): string {
	const digits = String(abs(units)).padStart(7, "0");
	const decimals = digits.slice(-6).replace(/0{1,4}$/, "");
	return `${digits.slice(0, -6)}.${decimals}`;
}

export function formatSignedUsdc(units: bigint): string {
	const amount = formatUsdc(units);
	if (amount === "0.00") return amount;
	return `${units < 0n ? "−" : "+"}${amount}`;
}
