import type { ScoredCall } from "./money";

/** What the seller says about one coin. `sure` is in percent for the stated direction. */
export type Answer = { rises: boolean; sure: number };

/** From 45% to 55%, both included, a call has no side: docs/specs/backend.md, section 7. A skipped coin is sent as 50%. */
const MIDDLE = 5000;
const NO_SIDE = 500;
const hasSide = (probability: number) =>
	Math.abs(probability - MIDDLE) > NO_SIDE;

/** The chance that the price ends higher, in basis points: "Won't rise" with 58% is 4200. */
export function probabilityOf({ rises, sure }: Answer): number {
	return (rises ? sure : 100 - sure) * 100;
}

/** The opposite of `probabilityOf`. Null when the call has no side. */
export function answerOf(probability: number): Answer | null {
	if (!hasSide(probability)) return null;
	const rises = probability > MIDDLE;
	return { rises, sure: (rises ? probability : 10_000 - probability) / 100 };
}

export function isRight({ probability, endedHigher }: ScoredCall): boolean {
	return hasSide(probability) && probability > MIDDLE === endedHigher;
}

/** How many calls came true, out of those that took a side. */
export function countRight(calls: readonly ScoredCall[]) {
	return {
		right: calls.filter(isRight).length,
		total: calls.filter((call) => hasSide(call.probability)).length,
	};
}
