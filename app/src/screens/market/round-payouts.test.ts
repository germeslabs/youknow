import { expect, it } from "vitest";
import type { MarketEntry, MarketRound } from "#/features/rounds";
import { signed } from "./format";
import { toMarket } from "./model";
import { paidRounds, payoutOf } from "./round-payouts";

const START = Date.UTC(2026, 11, 26, 10) / 1000;
const address = (digit: number) => `0x${`${digit}`.repeat(40)}` as const;

/** A forecast for 0.10 USDC, and what came back to each of its buyers. */
const forecast = (
	entryId: string,
	score: number | null,
	backs: (number | null)[],
): MarketEntry => ({
	entryId,
	seller: address(2),
	price: 100_000,
	maxCopies: 5,
	envelopeReady: true,
	probs: score === null ? null : [],
	score,
	purchases: backs.map((back, i) => ({
		buyer: address(3 + i),
		time: START,
		back,
	})),
});

/** Round number 1 ends at 10:10 UTC. */
const roundOf = (
	number: number,
	entries: MarketEntry[],
	change: Partial<MarketRound> = {},
): MarketRound => ({
	chainId: 84532,
	market: address(1),
	roundId: `${number}`,
	kind: "demo",
	start: START + (number - 1) * 600,
	end: START + number * 600,
	isSettled: true,
	isVoided: false,
	assets: [],
	entries,
	...change,
});

const now = START + 20 * 600;
const marketOf = (rounds: MarketRound[]) =>
	toMarket({ now, asOf: now, isCut: true, rounds, testWallets: {} });
const payoutFor = (entries: MarketEntry[]) => {
	const [round] = marketOf([roundOf(1, entries)]).rounds;
	if (!round) throw new Error("No round");
	return payoutOf(round);
};
const won = (id: string) => forecast(id, -0.5, [150_000]);

it("adds up only what came on top, and shows a forecast once for all its copies", () => {
	const payout = payoutFor([
		forecast("1", -0.5, [150_000, 150_000]),
		forecast("2", 0.4, [60_000]),
	]);
	expect(signed(payout.extra)).toBe("+0.10");
	expect(payout.paidExtra).toBe(2);
	expect(payout.deals).toHaveLength(3);
	expect(payout.highlights.map(({ entry }) => entry.id)).toEqual(["1"]);
	expect(payout.highlights[0]?.back).toBeCloseTo(0.15);
});

it("takes only finished rounds where every buyer has a result", () => {
	const market = marketOf([
		roundOf(1, [won("1")]),
		roundOf(2, []),
		roundOf(3, [forecast("3", null, [null])]),
		roundOf(4, [won("4"), forecast("5", null, [null])]),
		roundOf(5, [won("6")], { isVoided: true }),
		roundOf(6, [won("7")], { isSettled: false }),
		roundOf(7, [forecast("8", 0.4, [60_000])]),
		roundOf(30, [won("9")]),
	]);
	const rounds = paidRounds(market, now, 10);
	expect(rounds.map(({ roundId }) => roundId)).toEqual(["1", "7"]);
	expect(rounds.map((round) => payoutOf(round).height > 0)).toEqual([
		true,
		false,
	]);
});

it("keeps the newest rounds in the order they ended", () => {
	const all = Array.from({ length: 12 }, (_, i) =>
		roundOf(i + 1, [won(`${i}`)]),
	);
	const ids = (count: number) =>
		paidRounds(marketOf(all.toReversed()), now, count).map(({ roundId }) =>
			Number(roundId),
		);
	expect(ids(10)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	expect(ids(6)).toEqual([7, 8, 9, 10, 11, 12]);
});

it("shows three forecasts, the ones that paid the most, and equal ones as they came", () => {
	const { highlights } = payoutFor([
		forecast("1", -0.2, [120_000]),
		forecast("2", -0.5, [150_000]),
		forecast("3", -0.2, [120_000]),
		forecast("4", -0.8, [180_000]),
		forecast("5", -0.9, []),
	]);
	expect(highlights.map(({ entry }) => entry.id)).toEqual(["4", "2", "1"]);
});

it("counts a tiny payment but draws no column for it", () => {
	const payout = payoutFor([forecast("1", -0.0004, [100_040])]);
	expect(payout.paidExtra).toBe(1);
	expect(payout.height).toBe(0);
	expect(payout.highlights).toEqual([]);
});
