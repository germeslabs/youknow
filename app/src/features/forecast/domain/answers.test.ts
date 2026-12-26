import { expect, it } from "vitest";
import { answerOf, countRight, probabilityOf } from "./answers";

it.each([
	[{ rises: true, sure: 64 }, 6400],
	[{ rises: false, sure: 58 }, 4200],
])("reads %o as the chance of a higher price", (answer, probability) => {
	expect(probabilityOf(answer)).toBe(probability);
	expect(answerOf(probability)).toEqual(answer);
});

it("sees no side from 45% to 55%", () => {
	expect([4500, 5000, 5500].map(answerOf)).toEqual([null, null, null]);
	expect(answerOf(4499)).not.toBeNull();
	expect(answerOf(5501)).not.toBeNull();
});

it("counts only the calls that took a side", () => {
	expect(
		countRight([
			{ probability: 6400, endedHigher: true },
			{ probability: 5000, endedHigher: false },
			{ probability: 5500, endedHigher: false },
		]),
	).toEqual({ right: 1, total: 1 });
});
