import { describe, expect, it } from "vitest";
import {
	buyerReturn,
	depositFor,
	formatExactUsdc,
	formatSignedUsdc,
	formatUsdc,
	returnLimits,
	scoreOf,
	sellerShare,
	usdc,
} from "./money";

const wrong = (sure: number) => ({
	probability: sure * 100,
	endedHigher: false,
});

describe("what comes back", () => {
	it.each([
		[60, "7.48"],
		[70, "9.82"],
		[80, "12.52"],
	])(
		"is right for 5 USDC when both calls are wrong at %i%%",
		(sure, amount) => {
			const back = buyerReturn(usdc(5), scoreOf([wrong(sure), wrong(sure)]));
			expect(formatUsdc(back)).toBe(amount);
		},
	);

	it("stays inside the limits of the spec", () => {
		expect(returnLimits(usdc(5))).toEqual({
			least: 720_000n,
			afterMiss: 12_520_000n,
			neverOpened: 13_000_000n,
		});
	});

	it("rounds the seller's share down and gives the rest to the buyer", () => {
		expect(sellerShare(5n, 5_000_000_000n)).toBe(2n);
		expect(sellerShare(5n, -5_000_000_000n)).toBe(-3n);
		expect(buyerReturn(5n, -5_000_000_000n)).toBe(8n);
	});

	it("cuts the mean score toward zero", () => {
		const calls = [6001, 5000, 5000].map((probability) => ({
			probability,
			endedHigher: false,
		}));
		// The sum is -4,964,320,360. Rounding down would end with 454.
		expect(scoreOf(calls)).toBe(-1_654_773_453n);
	});
});

it("asks 4.80 for three copies at 1 USDC", () => {
	expect(formatExactUsdc(depositFor(usdc(1), 3))).toBe("4.80");
});

describe("amounts on the screen", () => {
	it("keeps the parts of a price adding up", () => {
		expect(formatUsdc(2_945_000n)).toBe("2.94");
		expect(formatUsdc(usdc(5) - 2_945_000n)).toBe("2.06");
	});

	it("shows a sign only for an amount that is not zero", () => {
		expect(formatSignedUsdc(210_000n)).toBe("+0.21");
		expect(formatSignedUsdc(-3_256_800n)).toBe("−3.26");
		expect(formatSignedUsdc(-4000n)).toBe("0.00");
	});

	it.each([
		[usdc(5), "5.00"],
		[usdc(100), "100.00"],
		[1_500_000n, "1.50"],
		[5000n, "0.005"],
		[5n, "0.000005"],
	])("does not round a price: %s", (units, text) => {
		expect(formatExactUsdc(units)).toBe(text);
	});
});
