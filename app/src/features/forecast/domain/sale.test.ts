import { expect, it } from "vitest";
import { formatSignedUsdc, usdc } from "./money";
import { answerOf, countRight, probabilityOf, saleOutlook } from "./sale";

it.each([
	[{ rises: true, sure: 64 }, 6400],
	[{ rises: false, sure: 58 }, 4200],
	[null, 5000],
])("sends %o as the chance of a higher price", (answer, probability) => {
	expect(probabilityOf(answer)).toBe(probability);
	expect(answerOf(probability)).toEqual(answer);
});

it("counts only the calls that took a side", () => {
	expect(
		countRight([
			{ probability: 6400, endedHigher: true },
			{ probability: 5000, endedHigher: false },
		]),
	).toEqual({ right: 1, total: 1 });
});

it("earns and loses half with one of two coins", () => {
	const eth = { rises: true, sure: 80 };
	const both = saleOutlook([eth, eth], usdc(2), 5);
	const one = saleOutlook([eth, null], usdc(2), 5);
	expect(formatSignedUsdc(both.ifRight)).toBe("+8.56");
	expect(formatSignedUsdc(both.ifWrong)).toBe("−15.04");
	expect(one.ifRight * 2n).toBe(both.ifRight);
	expect(one.ifWrong * 2n).toBe(both.ifWrong);
});
