import {
	assetScore,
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

/** The most a buyer can get back, the price included. */
export function largestRefunds(price: bigint) {
	return {
		afterMiss: refundOf(price, assetScore(MAX_PROBABILITY, false)),
		ifNotRevealed: refundOf(price, UNREVEALED_SCORE),
	};
}

/** USDC base units as an amount: 1500000 becomes "1.5 USDC". */
export function formatUsdc(units: bigint): string {
	const digits = String(units).padStart(7, "0");
	const cents = digits.slice(-6).replace(/0+$/, "");
	return `${digits.slice(0, -6)}${cents && `.${cents}`} USDC`;
}

export function formatTime(seconds: bigint): string {
	return new Date(Number(seconds) * 1000)
		.toISOString()
		.replace("T", " ")
		.replace(".000Z", " UTC");
}
