import { feeds, isUnsure } from "@youknow/shared";
import { expect, it } from "vitest";
import { describeForecast, orderProbabilities } from "./forecast";

const [eth, sol] = feeds.map((feed) => feed.id) as [string, string];
const unknown = `0x${"9".repeat(64)}`;

it("puts probabilities into the order of the round, whatever order they came in", () => {
	const given = { SOL: 4500, ETH: 6200 };
	expect(orderProbabilities([eth, sol], given)).toEqual([6200, 4500]);
	expect(orderProbabilities([sol, eth], given)).toEqual([4500, 6200]);
});

it("takes an asset without a name by the id of its feed", () => {
	expect(orderProbabilities([unknown], { [unknown]: 3000 })).toEqual([3000]);
});

it.each([
	["a missing asset", { ETH: 6200 }],
	["an asset of another round", { ETH: 6200, SOL: 4500, BTC: 5000 }],
	["another spelling", { ETH: 6200, sol: 4500 }],
	["nothing", {}],
])("refuses %s", (_, given) => {
	expect(orderProbabilities([eth, sol], given)).toBeUndefined();
});

it("shows a forecast by asset, clipped like in the contract", () => {
	expect(describeForecast([eth, sol], [9500, 5000])).toEqual([
		{ asset: "ETH", probability: 8000, isUnsure: false },
		{ asset: "SOL", probability: 5000, isUnsure: true },
	]);
	expect(() => describeForecast([eth, sol], [5000])).toThrow();
});

it.each([
	[4499, false],
	[4500, true],
	[5500, true],
	[5501, false],
])("%s is without a firm opinion: %s", (probability, expected) => {
	expect(isUnsure(probability)).toBe(expected);
});
