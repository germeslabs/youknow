import { assetScore, SCORE_SCALE } from "@youknow/shared";

/** The price of the invented forecast on the page, in USDC base units. */
const price = 5_000_000n;

const usdc = (units: bigint) => (Number(units) / 1e6).toFixed(2);

/** What the seller earns when every call was right, or loses when every call was wrong, like the contract counts it. */
const result = (confidence: number, right: boolean) =>
	(price * assetScore(confidence * 100, right)) / SCORE_SCALE;

export const example = {
	confidence: 80,
	price: usdc(price),
	back: usdc(price - result(80, false)),
	fromDeposit: usdc(-result(80, false)),
};

export type Stake = { confidence: number; earns: string; pays: string };

/** The same forecast at every confidence that has a side, from 51% to the limit of the contract, 80%. */
export const stakes: readonly Stake[] = Array.from({ length: 30 }, (_, i) => {
	const confidence = 51 + i;
	return {
		confidence,
		earns: usdc(result(confidence, true)),
		pays: usdc(-result(confidence, false)),
	};
});
