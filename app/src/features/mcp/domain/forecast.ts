import { findFeed, MAX_PROBABILITY, MIN_PROBABILITY } from "@youknow/shared";

/** An asset by its symbol, or by the id of its feed when we have no name for it. */
export function assetName(feedId: string): string {
	return findFeed(feedId)?.symbol ?? feedId;
}

/** Between 45% and 55% a seller takes no side: such a forecast earns almost nothing whatever happens. */
export function isUnsure(probability: number): boolean {
	return probability >= 4500 && probability <= 5500;
}

export type AssetForecast = {
	asset: string;
	/** Basis points for "ends higher", clipped like in the contract. */
	probability: number;
	isUnsure: boolean;
};

export function describeForecast(
	assets: readonly string[],
	probs: readonly number[],
): AssetForecast[] {
	if (assets.length !== probs.length)
		throw new Error("The forecast does not fit the assets of its round");
	return assets.map((asset, index) => {
		const stated = probs[index] ?? 0;
		const probability = Math.min(
			Math.max(stated, MIN_PROBABILITY),
			MAX_PROBABILITY,
		);
		return {
			asset: assetName(asset),
			probability,
			isUnsure: isUnsure(probability),
		};
	});
}
