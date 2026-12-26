import { answerOf, isRight } from "#/features/forecast";
import type { Asset } from "#/features/product-display";
import type { NoteFace } from "#/widgets/banknotes";

/** One opened call. Never build it from a sealed forecast. */
export type OpenedCall = {
	asset: Asset;
	/** Basis points for "ends higher". */
	probability: number;
	/** Null until the round has a result. */
	endedHigher: boolean | null;
	/** The change of the price in percent, now or at the end. */
	change?: string;
};

export function noteFace({
	asset,
	probability,
	endedHigher,
	change,
}: OpenedCall): NoteFace {
	const answer = answerOf(probability);
	const percent =
		change === undefined
			? undefined
			: `${(Number(change) > 0 && !change.startsWith("+") ? "+" : "") + change.replace("-", "−")}%`;
	return {
		asset,
		answer,
		outcome:
			!answer || endedHigher === null
				? undefined
				: isRight({ probability, endedHigher })
					? "Right"
					: "Wrong",
		detail: percent && endedHigher === null ? `Now ${percent}` : percent,
	};
}
