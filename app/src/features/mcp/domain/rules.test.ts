import { expect, it } from "vitest";
import { describeMarketRules } from "./rules";

it("shows the score table and the example from docs/specs/contract.md", () => {
	const rules = describeMarketRules();

	expect(rules.scores).toEqual([
		{ stated: "50%", cameTrue: "0%", didNot: "0%" },
		{ stated: "55%", cameTrue: "+27.1%", didNot: "-28.9%" },
		{ stated: "60%", cameTrue: "+42.4%", didNot: "-49.6%" },
		{ stated: "70%", cameTrue: "+67.6%", didNot: "-96.4%" },
		{ stated: "80%", cameTrue: "+85.6%", didNot: "-150.4%" },
	]);
	expect(rules.example).toBe(
		"One asset, price 10 USDC, stated 80%. If it comes true, the seller earns 8.56 and the buyer gets 1.44 back. If not, the buyer gets 25.04: the 10 paid and 15.04 from the seller's deposit.",
	);
	expect(rules.limits).toEqual({
		minProbability: 2000,
		maxProbability: 8000,
		collateralPerCopy: "1.6 of the price",
		unrevealedScore: "-160%",
	});
});

it("tells both sides what they can lose or get", () => {
	const { seller, buyer } = describeMarketRules();

	expect(seller.join(" ")).toContain("at most 1.504 of the price");
	expect(seller.join(" ")).toContain("costs 1.6 of the price");
	expect(seller.join(" ")).toContain("at least 0.01 USDC");
	expect(buyer.join(" ")).toContain("up to 1.504 of the price before rounding");
	expect(buyer.join(" ")).toContain(
		"5 base units or 0.000005 USDC, the largest compensation after a miss is 8 units, 1.6 of the price",
	);
});
