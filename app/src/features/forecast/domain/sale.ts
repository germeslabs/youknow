import { type ScoredCall, scoreOf, sellerShare } from "./money";

/** What a person says about one coin. `sure` is in percent for the stated direction. */
export type Answer = { rises: boolean; sure: number };

/** The limits of the form, not of the contract: docs/specs/site.md, section 5. */
export const saleLimits = {
	sure: { min: 56, max: 80, start: 65 },
	price: { min: 1, max: 100, start: 1 },
	copies: { min: 1, max: 20, start: 3 },
} as const;

/** A coin without an answer is sent as 50%, which scores zero. */
export const NO_OPINION = 5000;

/** The chance that the price ends higher, in basis points: "Won't rise" with 58% is 4200. */
export function probabilityOf(answer: Answer | null): number {
	if (!answer) return NO_OPINION;
	return (answer.rises ? answer.sure : 100 - answer.sure) * 100;
}

/** The opposite of `probabilityOf`. Null when the forecast has no side. */
export function answerOf(probability: number): Answer | null {
	if (probability === NO_OPINION) return null;
	const rises = probability > NO_OPINION;
	return { rises, sure: (rises ? probability : 10_000 - probability) / 100 };
}

export function isRight({ probability, endedHigher }: ScoredCall): boolean {
	return probability !== NO_OPINION && probability > NO_OPINION === endedHigher;
}

/** How many calls came true, out of those that took a side. */
export function countRight(calls: readonly ScoredCall[]) {
	return {
		right: calls.filter(isRight).length,
		total: calls.filter((call) => call.probability !== NO_OPINION).length,
	};
}

/** What the seller gains or loses when every answer is right or wrong and all copies are sold. */
export function saleOutlook(
	answers: readonly (Answer | null)[],
	price: bigint,
	copies: number,
) {
	const gain = (right: boolean) => {
		const calls = answers.map((answer) => ({
			probability: probabilityOf(answer),
			endedHigher: right === (answer?.rises ?? true),
		}));
		return sellerShare(price, scoreOf(calls)) * BigInt(copies);
	};
	return { ifRight: gain(true), ifWrong: gain(false) };
}
