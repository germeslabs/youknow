import { isUnsure } from "@youknow/shared";
import type { Round } from "./round";

export type AssetForecast = Pick<
	Round["assets"][number],
	"feedId" | "symbol" | "up"
> & {
	/** Clipped to 20-80%, like in the contract. Null when the forecast was never revealed. */
	probability: number | null;
};

/** How forecasts of one asset did. The formulas are in docs/specs/backend.md, section 7. */
export type AssetStats = Pick<AssetForecast, "feedId" | "symbol"> & {
	forecasts: number;
	/** How many times a forecast took a side on this asset. `accuracy` and `confidence` are about these. */
	calls: number;
	/** The calls that said "higher". */
	higherCalls: number;
	/** Basis points. Null without calls, never zero. */
	accuracy: number | null;
	confidence: number | null;
	/** 10,000,000,000 is 100% of the price. */
	avgScore: string;
};

/** Null when the forecast took no side. */
export function toCall({ probability, up }: AssetForecast) {
	if (probability === null || isUnsure(probability)) return null;
	const isHigher = probability > 5000;
	return {
		isHigher,
		confidence: Math.max(probability, 10_000 - probability),
		// By the result in the contract: with equal prices "not higher" is right.
		isRight: isHigher === up,
	};
}

export type Call = NonNullable<ReturnType<typeof toCall>>;

export function measureCalls(calls: readonly Call[]) {
	const right = calls.filter(({ isRight }) => isRight).length;
	const confidence = calls.reduce((sum, call) => sum + call.confidence, 0);
	return {
		calls: calls.length,
		accuracy: calls.length ? Math.round((10_000 * right) / calls.length) : null,
		confidence: calls.length ? Math.round(confidence / calls.length) : null,
	};
}

const UNREVEALED_SCORE = -16_000_000_000;

/** The part of one asset in the score of the contract, which is the mean of these parts. */
function scoreOf({ probability, up }: AssetForecast): number {
	if (probability === null) return UNREVEALED_SCORE;
	const distance = probability - (up ? 10_000 : 0);
	const side = probability === 5000 ? 0 : probability > 5000 === up ? 1 : -1;
	return 90 * (1e8 - 4 * distance ** 2) + 10 * side * 1e8;
}

/** One for each asset. Those with the most forecasts come first. */
export function toAssetStats(
	forecasts: readonly AssetForecast[],
): AssetStats[] {
	const byAsset = new Map<string, AssetForecast[]>();
	for (const forecast of forecasts) {
		const known = byAsset.get(forecast.feedId);
		if (known) known.push(forecast);
		else byAsset.set(forecast.feedId, [forecast]);
	}
	return [...byAsset.values()]
		.flatMap((ofAsset) => {
			const [first] = ofAsset;
			if (!first) return [];
			const calls = ofAsset.flatMap((forecast) => toCall(forecast) ?? []);
			const total = ofAsset.reduce((sum, one) => sum + scoreOf(one), 0);
			return {
				feedId: first.feedId,
				symbol: first.symbol,
				forecasts: ofAsset.length,
				...measureCalls(calls),
				higherCalls: calls.filter(({ isHigher }) => isHigher).length,
				avgScore: String(BigInt(total) / BigInt(ofAsset.length)),
			};
		})
		.sort(
			(one, other) =>
				other.forecasts - one.forecasts || (one.feedId < other.feedId ? -1 : 1),
		);
}
