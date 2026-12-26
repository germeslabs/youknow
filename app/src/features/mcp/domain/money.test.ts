import { expect, it } from "vitest";
import {
	collateralFor,
	formatPrice,
	formatTime,
	formatUsdc,
	largestRefunds,
} from "./money";

it("computes the refunds of contract.md", () => {
	expect(largestRefunds(10_000_000n)).toEqual({
		afterMiss: 25_040_000n,
		ifNotRevealed: 26_000_000n,
	});
});

it("rounds in favour of the buyer, like the contract", () => {
	// The seller's share is floor(5 * -1.504) = -8.
	expect(largestRefunds(5n).afterMiss).toBe(13n);
});

it("locks 1.6 of the price for every copy", () => {
	expect(collateralFor(1_000_000n, 3)).toBe(4_800_000n);
	expect(collateralFor(5n, 1)).toBe(8n);
});

it.each([
	[1_000_000n, "1 USDC"],
	[1_500_000n, "1.5 USDC"],
	[25_040_000n, "25.04 USDC"],
	[5n, "0.000005 USDC"],
	[0n, "0 USDC"],
])("shows %s base units as %s", (units, text) => {
	expect(formatUsdc(units)).toBe(text);
});

it.each([
	["345012000000", -8, "3450.12"],
	["5", -8, "0.00000005"],
	["100000000", -8, "1"],
	["7", 0, "7"],
	[null, -8, null],
	["345012000000", null, null],
])("shows the price %s with the scale %s as %s", (price, expo, text) => {
	expect(formatPrice(price, expo)).toBe(text);
});

it("shows a time in UTC", () => {
	expect(formatTime(1_798_268_400n)).toBe("2026-12-26 07:00:00 UTC");
});
