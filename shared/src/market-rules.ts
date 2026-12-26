/**
 * Numbers fixed in the market contract. A test compares them with the Solidity source.
 * Probabilities are in basis points, scores are integers where `SCORE_SCALE` is 100% of the price.
 */
export const MIN_PROBABILITY = 2000;
export const MAX_PROBABILITY = 8000;
export const COLLATERAL_NUM = 16n;
export const COLLATERAL_DEN = 10n;
export const PRICE_STEP = 5n;
export const MAX_ASSETS = 16;
export const SCORE_SCALE = 10_000_000_000n;
export const UNREVEALED_SCORE = -16_000_000_000n;

/**
 * The lowest price of a copy that our server accepts, in USDC base units: 0.01 USDC. Not a rule of the contract, which
 * takes any multiple of `PRICE_STEP`: at a few base units rounding takes away what a good forecast earns.
 */
export const MIN_SALE_PRICE = 10_000n;

/** The score of one asset, computed like `ForecastScore.score` in the contract. */
export function assetScore(probability: number, endedHigher: boolean): bigint {
	const clipped = Math.min(Math.max(probability, MIN_PROBABILITY), MAX_PROBABILITY);
	const miss = BigInt(endedHigher ? 10_000 - clipped : clipped);
	const side = miss < 5000n ? 1n : miss > 5000n ? -1n : 0n;
	return 90n * (100_000_000n - 4n * miss * miss) + 10n * side * 100_000_000n;
}
