import { describe, expect, it } from "vitest";
import {
	buyerEnding,
	buyerPayout,
	type DealFacts,
	sellerEnding,
	sellerGain,
	sellerPayout,
} from "./ending";
import { formatUsdc, type ScoredCall, usdc } from "./money";

const end = 1_800_000_000;
const settledAt = end + 60;

function revealed(...calls: [number, boolean][]): DealFacts {
	return {
		phase: "reveal",
		entry: "revealed",
		now: settledAt + 30,
		end,
		settledAt,
		calls: calls.map(
			([probability, endedHigher]): ScoredCall => ({
				probability,
				endedHigher,
			}),
		),
	};
}
function hidden(facts: Partial<DealFacts>): DealFacts {
	return {
		phase: "awaiting",
		entry: "sealed",
		now: end + 1,
		end,
		settledAt: null,
		calls: null,
		...facts,
	};
}
const never = hidden({ phase: "closed", entry: "unrevealed", settledAt });
const cancelled = hidden({ phase: "voided", entry: "voided" });

describe("the ending for a buyer", () => {
	it.each([
		["right", revealed([7100, true], [3800, false])],
		["wrong", revealed([8000, false], [2000, true])],
		["mixed", revealed([6000, true], [6000, false])],
		["right", revealed([6400, true], [5000, false])],
		["wrong", revealed([6400, false], [5000, false])],
		["noOpinion", revealed([5000, true], [5000, false])],
		["neverOpened", never],
		["cancelled", cancelled],
		["counting", hidden({ now: end + 600 })],
		["noPrice", hidden({ now: end + 601 })],
		["counting", hidden({ phase: "reveal", settledAt, now: settledAt + 600 })],
		[
			"waitingForSeller",
			hidden({ phase: "reveal", settledAt, now: settledAt + 601 }),
		],
		[null, hidden({ phase: "open" })],
		[null, hidden({ phase: "live" })],
	])("is %s", (ending, facts) => {
		expect(buyerEnding(facts)).toBe(ending);
	});

	it.each([
		["2.06", 5, revealed([7100, true], [3800, false])],
		["12.52", 5, revealed([2000, true], [8000, false])],
		["13.00", 5, never],
		["5.00", 5, cancelled],
		["5.00", 5, revealed([5000, true], [5000, true])],
	])("brings back %s", (amount, price, facts) => {
		expect(formatUsdc(buyerPayout(facts, usdc(price)))).toBe(amount);
	});
});

describe("the ending for a seller", () => {
	const price = usdc(2);

	it.each([
		["earned", 3, revealed([6400, true], [4200, false])],
		["lost", 3, revealed([6400, false], [4200, true])],
		// One of two right can be either.
		["earned", 3, revealed([8000, true], [5600, false])],
		["lost", 3, revealed([5600, true], [8000, false])],
		["even", 3, revealed([5000, true], [5000, false])],
		["neverOpened", 3, never],
		["nobodyBought", 0, revealed([6400, true], [4200, false])],
		["nobodyBought", 0, never],
		["cancelled", 0, cancelled],
		["counting", 0, hidden({})],
		["noPrice", 3, hidden({ now: end + 3600 })],
		[null, 3, hidden({ phase: "live" })],
	])("is %s with %i copies sold", (ending, sold, facts) => {
		expect(sellerEnding(facts, price, sold)).toBe(ending);
	});

	it("is even when the money is less than a cent", () => {
		const facts = revealed([5100, true]);
		expect(sellerGain(facts, 50_000n, 1)).toBeLessThan(10_000n);
		expect(sellerEnding(facts, 50_000n, 1)).toBe("even");
	});

	it("matches the amounts of the spec", () => {
		const won = revealed([6400, true], [4200, false]);
		const lost = revealed([6400, false], [4200, true]);
		expect(formatUsdc(sellerGain(won, price, 3))).toBe("2.70");
		expect(formatUsdc(sellerGain(lost, price, 3))).toBe("3.26");
		expect(sellerGain(never, price, 3)).toBe(-9_600_000n);
		const copies = { sold: 3, copies: 5 };
		expect(formatUsdc(sellerPayout(lost, price, copies))).toBe("12.74");
		expect(sellerPayout(cancelled, price, copies)).toBe(usdc(16));
	});
});
