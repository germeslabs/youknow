import { expect, it } from "vitest";
import type { MarketRound } from "#/features/rounds";
import { amount } from "./format";
import { mainRound, toMarket } from "./model";
import { changeOf, figuresOf, roundClock } from "./round-state";

const START = Date.UTC(2026, 11, 26, 10) / 1000;
const address = (digit: number) => `0x${`${digit}`.repeat(40)}` as const;

/** From 10:00 to 10:10: purchases at 0.05, 0.05 and 0.08 USDC from two sellers. */
const example: MarketRound = {
	chainId: 84532,
	market: address(1),
	roundId: "1",
	kind: "demo",
	start: START,
	end: START + 600,
	isSettled: false,
	isVoided: false,
	assets: ["BTC", "ETH", "SOL"].map((symbol) => ({
		symbol,
		startPrice: null,
		endPrice: null,
		up: null,
	})),
	entries: [
		{ seller: address(2), price: 50_000, buyers: [address(4), address(5)] },
		{ seller: address(3), price: 80_000, buyers: [address(4)] },
	].map(({ seller, price, buyers }, i) => ({
		entryId: `${i}`,
		seller,
		price,
		maxCopies: 5,
		envelopeReady: true,
		probs: null,
		score: null,
		purchases: buyers.map((buyer) => ({ buyer, time: START, back: null })),
	})),
};

const marketOf = (...rounds: MarketRound[]) =>
	toMarket({
		now: START,
		asOf: START,
		isCut: false,
		rounds,
		testWallets: {},
	});
const roundOf = (change: Partial<MarketRound> = {}) => {
	const [round] = marketOf({ ...example, ...change }).rounds;
	if (!round) throw new Error("No round");
	return round;
};
/** The example with a result. The first `paid` of its purchases have come back. */
const settled = (paid: number): Partial<MarketRound> => {
	let count = 0;
	return {
		isSettled: true,
		entries: example.entries.map((entry) => ({
			...entry,
			purchases: entry.purchases.map((purchase) => ({
				...purchase,
				back: count++ < paid ? 60_000 : null,
			})),
		})),
	};
};

it("counts every purchase and each seller once", () => {
	const { bought, sellers, paid } = figuresOf(roundOf());
	expect({ bought, sellers, paid: amount(paid) }).toEqual({
		bought: 3,
		sellers: 2,
		paid: "0.18",
	});
	expect(figuresOf(roundOf({ entries: [] }))).toEqual({
		bought: 0,
		sellers: 0,
		paid: 0,
	});
});

it("goes from the start to the end by the clock it is given", () => {
	const round = roundOf();
	expect(roundClock(round, START - 1)).toEqual({
		phase: "waiting",
		seconds: 1,
	});
	expect(roundClock(round, START)).toEqual({ phase: "running", seconds: 600 });
	expect(roundClock(round, START + 210)).toEqual({
		phase: "running",
		seconds: 390,
	});
	expect(roundClock(round, START + 599).seconds).toBe(1);
	expect(roundClock(round, START + 600)).toEqual({
		phase: "counting",
		seconds: 0,
	});
});

it("is done only after the last payout", () => {
	const phaseOf = (change: Partial<MarketRound>) =>
		roundClock(roundOf(change), START + 700).phase;
	expect(phaseOf(settled(0))).toBe("counting");
	expect(phaseOf(settled(2))).toBe("counting");
	expect(phaseOf(settled(3))).toBe("done");
});

it("tells a missing price from one that stands still, and prefers the prices of the result", () => {
	const series = {
		step: 1,
		seconds: 1,
		prices: { BTC: [100, 100], ETH: [100, 102] },
	};
	const round = roundOf();
	expect(changeOf(round, series, "BTC")).toBe(0);
	expect(changeOf(round, series, "ETH")).toBeCloseTo(2);
	expect(changeOf(round, series, "SOL")).toBeNull();
	expect(changeOf(round, undefined, "BTC")).toBeNull();
	const over = roundOf({
		assets: [{ symbol: "ETH", startPrice: 100, endPrice: 99, up: false }],
	});
	expect(changeOf(over, series, "ETH")).toBeCloseTo(-1);
});

it("does not let a cancelled round take the place of a running one", () => {
	const cancelled = {
		...example,
		roundId: "2",
		end: START + 300,
		isVoided: true,
	};
	const round = mainRound(marketOf(cancelled, example), START + 310);
	expect(round?.roundId).toBe("1");
});
