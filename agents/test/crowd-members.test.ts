import { expect, it } from "vitest";
import { drawFrom, newMembers, readSignal, sellers } from "../src/crowd-members";

it.each(sellers.map((seller) => [seller.name, seller] as const))("%s always gives a clear and allowed probability", (_, { choose }) => {
	for (const short of [-9, -0.1, 0, 0.1, 9]) {
		for (const random of [0, 0.3, 0.5, 0.999999]) {
			const probability = choose({ short, long: -short }, random);
			expect(probability).toBeGreaterThanOrEqual(2000);
			expect(probability).toBeLessThanOrEqual(8000);
			expect(Math.abs(probability - 5000)).toBeGreaterThanOrEqual(600);
		}
	}
});

it("reads the direction of the prices, the newest first", () => {
	const rising = Array.from({ length: 61 }, (_, index) => 200 - index);
	expect(readSignal(rising).short).toBeGreaterThan(1);
	expect(readSignal([...rising].reverse()).long).toBeLessThan(-1);
	expect(readSignal(Array(61).fill(5))).toEqual({ short: 0, long: 0 });
});

it("draws the same number for the same round, spread over the whole range", () => {
	expect(drawFrom("a")).toBe(drawFrom("a"));
	const draws = Array.from({ length: 2000 }, (_, index) => drawFrom(`84532/0xabc/${index} BUYER_2 TREND`));
	expect(draws.filter((draw) => draw < 0.6).length / 2000).toBeCloseTo(0.6, 1);
	expect(newMembers).toHaveLength(14);
});
