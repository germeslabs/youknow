import { expect, it } from "vitest";
import { changeOf, formatPrice, type PriceHour, priceLine } from "./price-line";

const hour = (
	time: string,
	start: number | null,
	end: number | null,
): PriceHour => ({ time, start, end });

it("draws the start of each hour and the end of the last one", () => {
	const { points, line, wash, end, last, change } = priceLine([
		hour("12:00", 100, 109),
		hour("13:00", 110, 105),
	]);
	expect(points).toEqual([
		{ x: 0, y: 86 },
		{ x: 50, y: 8 },
		{ x: 100, y: 47 },
	]);
	expect(line).toBe("M0.00 86.00L50.00 8.00L100.00 47.00");
	expect(wash).toBe(`${line}L100.00 100L0.00 100Z`);
	expect(end).toEqual({ x: 100, y: 47 });
	expect(last).toBe(105);
	expect(change).toBeCloseTo(5);
});

it("keeps a flat price in the middle", () => {
	const { points, change } = priceLine([hour("13:00", 100, 100)]);
	expect(points.map((point) => point?.y)).toEqual([47, 47]);
	expect(change).toBe(0);
});

it("leaves a gap where there was no price", () => {
	const { points, line, end, last } = priceLine([
		hour("10:00", 100, 101),
		hour("11:00", 102, null),
		hour("12:00", null, 104),
		hour("13:00", 105, null),
	]);
	expect(points[2]).toBeNull();
	expect(line.match(/M/g)).toHaveLength(2);
	expect(end?.x).toBe(75);
	expect(last).toBe(105);
	expect(changeOf(102, null)).toBeNull();
});

it("draws nothing without any price", () => {
	expect(priceLine([hour("13:00", null, null)])).toMatchObject({
		line: "",
		wash: "",
		end: null,
		last: null,
		change: null,
	});
});

it.each([
	[3389.4, "3,389"],
	[187.4, "187.40"],
	[0.12345, "0.1235"],
])("writes %d as %s", (price, text) => {
	expect(formatPrice(price)).toBe(text);
});
