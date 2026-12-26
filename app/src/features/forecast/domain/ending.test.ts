import { describe, expect, it } from "vitest";
import { buyerPayout, type DealFacts, endingOf, sellerGain } from "./ending";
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

describe("the ending", () => {
	it.each([
		["right", revealed([7100, true], [3800, false])],
		["wrong", revealed([8000, false], [2000, true])],
		["mixed", revealed([6000, true], [6000, false])],
		["right", revealed([6400, true], [5000, false])],
		["wrong", revealed([6400, false], [5000, false])],
		["noOpinion", revealed([5000, true], [5500, false])],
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
		expect(endingOf(facts)).toBe(ending);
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

it("gives the seller of the spec's example what the buyer did not get back", () => {
	const won = revealed([6400, true], [4200, false]);
	const lost = revealed([6400, false], [4200, true]);
	expect(formatUsdc(sellerGain(won, usdc(2)))).toBe("0.90");
	expect(formatUsdc(sellerGain(lost, usdc(2)))).toBe("1.09");
	expect(sellerGain(never, usdc(2))).toBe(-3_200_000n);
	expect(sellerGain(cancelled, usdc(2))).toBe(0n);
});
