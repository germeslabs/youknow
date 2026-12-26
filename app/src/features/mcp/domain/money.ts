import {
	assetScore,
	COLLATERAL_DEN,
	COLLATERAL_NUM,
	MAX_PROBABILITY,
	SCORE_SCALE,
	UNREVEALED_SCORE,
} from "@youknow/shared";

/** What a buyer gets back for one copy: the contract rounds the seller's share down, so the buyer gets the rest. */
function refundOf(price: bigint, score: bigint): bigint {
	const product = price * score;
	const share = product / SCORE_SCALE;
	return price - (product % SCORE_SCALE < 0n ? share - 1n : share);
}

/** The score if every asset goes against the forecast: the mean over the assets, truncated like in the contract. */
export function worstScore(probs: readonly number[]): bigint {
	const sum = probs.reduce(
		(total, probability) => total + assetScore(probability, probability < 5000),
		0n,
	);
	return sum / BigInt(probs.length);
}

/** The most a buyer can get back, the price included. Without `probs`, for a forecast nobody has seen yet. */
export function largestRefunds(
	price: bigint,
	probs: readonly number[] = [MAX_PROBABILITY],
) {
	return {
		afterMiss: refundOf(price, worstScore(probs)),
		ifNotRevealed: refundOf(price, UNREVEALED_SCORE),
	};
}

/** What a seller locks to sell this many copies. The price is a multiple of 5, so nothing is rounded. */
export function collateralFor(price: bigint, copies: number): bigint {
	return (price * COLLATERAL_NUM * BigInt(copies)) / COLLATERAL_DEN;
}

/** USDC base units as an amount: 1500000 becomes "1.5 USDC". */
export function formatUsdc(units: bigint): string {
	const digits = String(units).padStart(7, "0");
	const cents = digits.slice(-6).replace(/0+$/, "");
	return `${digits.slice(0, -6)}${cents && `.${cents}`} USDC`;
}

/** With a sign: what somebody gained or lost. */
export function formatResult(units: bigint): string {
	if (units === 0n) return formatUsdc(units);
	return units < 0n ? `−${formatUsdc(-units)}` : `+${formatUsdc(units)}`;
}

/** A price of the oracle in dollars, exact. Null without a price, or for a feed whose scale we do not know. */
export function formatPrice(
	price: string | null,
	expo: number | null,
): string | null {
	if (price === null || expo === null || expo > 0) return null;
	const digits = price.padStart(1 - expo, "0");
	const point = digits.length + expo;
	const cents = digits.slice(point).replace(/0+$/, "");
	return `${digits.slice(0, point)}${cents && `.${cents}`}`;
}

export function formatTime(seconds: bigint): string {
	return new Date(Number(seconds) * 1000)
		.toISOString()
		.replace("T", " ")
		.replace(".000Z", " UTC");
}
