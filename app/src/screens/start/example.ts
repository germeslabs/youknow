import { assetScore, SCORE_SCALE } from "@youknow/shared";

/** The price of the invented forecast on the page, in USDC base units. */
const price = 5_000_000n;

const usdc = (units: bigint) => (Number(units) / 1e6).toFixed(2);

/** What the buyer gets when every call was wrong, counted like the contract does. */
function paidBack(confidence: number) {
	const score = assetScore(confidence * 100, false);
	return price - (price * score) / SCORE_SCALE;
}

export const example = {
	confidence: 80,
	price: usdc(price),
	back: usdc(paidBack(80)),
	fromDeposit: usdc(paidBack(80) - price),
};

/** The same forecast at three confidences, from the least to the most confident seller. */
export const refunds = ([60, 70, 80] as const).map((confidence) => ({
	confidence,
	back: usdc(paidBack(confidence)),
}));
