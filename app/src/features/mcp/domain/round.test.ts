import { feeds } from "@youknow/shared";
import { expect, it } from "vitest";
import {
	describeDelay,
	describeEntry,
	describeRound,
	describeSellers,
	type EntryData,
	type RoundData,
} from "./round";

const market = `0x${"a".repeat(40)}` as const;
const round: RoundData & { isBuyable: boolean } = {
	isBuyable: true,
	chainId: 84532,
	market,
	roundId: "1",
	kind: "hour",
	phase: "open",
	start: 100,
	end: 200,
	revealDeadline: null,
	benchmark: `0x${"0".repeat(64)}`,
	assets: feeds.slice(0, 3).map(({ id, expo }, index) => ({
		feedId: id,
		expo,
		startPrice: "345012000000",
		endPrice: "345012000000",
		up: index === 0,
	})),
	entryCount: 1,
	purchaseCount: 1,
};
const entry: EntryData = {
	chainId: 84532,
	market,
	entryId: "5",
	seller: `0x${"e".repeat(40)}`,
	commitHash: `0x${"4".repeat(64)}`,
	price: "1000000",
	sold: 1,
	maxCopies: 3,
	envelopeReady: true,
	state: "sealed",
	probs: null,
	score: null,
	sellerStats: null,
	testWallet: null,
};

it("shows prices in dollars and results by asset", () => {
	expect(describeRound(round)).toMatchObject({
		round: `84532/${market}/1`,
		assets: [
			{ asset: "ETH", startPrice: "3450.12", endedHigher: true },
			{ asset: "SOL", endPrice: "3450.12", endedHigher: false },
			{ asset: "BTC", endPrice: "3450.12", endedHigher: false },
		],
	});
});

it("names the benchmark, because a rising price can still be a miss", () => {
	expect(describeRound(round).benchmark).toBe("USD");
	const [eth] = feeds;
	expect(
		describeRound({ ...round, benchmark: eth?.id ?? "0x" }).benchmark,
	).toBe("ETH");
	const unknown = `0x${"9".repeat(64)}` as const;
	expect(describeRound({ ...round, benchmark: unknown }).benchmark).toBe(
		unknown,
	);
});

it("says whether an entry can be bought", () => {
	const isForSale = (change: Partial<EntryData>, isBuyable = true) =>
		describeEntry({ ...round, isBuyable }, { ...entry, ...change }).isForSale;

	expect(isForSale({})).toBe(true);
	expect(isForSale({ sold: 3 })).toBe(false);
	expect(isForSale({ envelopeReady: false })).toBe(false);
	expect(isForSale({}, false)).toBe(false);
});

it("keeps an unknown forecast and score as null, never as zero", () => {
	expect(describeEntry(round, entry)).toMatchObject({
		forecast: null,
		scorePercent: null,
	});
	expect(
		describeEntry(round, {
			...entry,
			probs: [6000, 5000, 3000],
			score: "-15040000000",
		}),
	).toMatchObject({
		forecast: [
			{ asset: "ETH", probability: 6000 },
			{ asset: "SOL", isUnsure: true },
			{ asset: "BTC", probability: 3000 },
		],
		scorePercent: -150.4,
	});
});

it("warns when the data is missing or old", () => {
	expect(describeDelay({ asOf: 940, now: 1000 })).toBeUndefined();
	expect(describeDelay({ asOf: 939, now: 1000 })).toContain("old");
	expect(describeDelay({ asOf: null, now: 1000 })).toContain("incomplete");
});

const sellerStats = {
	rounds: 30,
	soldRounds: 3,
	unrevealedRounds: 2,
	calls: 30,
	accuracy: 7000,
	confidence: 7200,
	avgScore: "-4801800000",
};

it("shows the results of a seller, and no history as null", () => {
	expect(describeEntry(round, entry).sellerStats).toBeNull();
	expect(
		describeEntry(round, { ...entry, sellerStats }).sellerStats,
	).toMatchObject({
		rounds: 30,
		unrevealedRounds: 2,
		calls: 30,
		avgScorePercent: -48.018,
	});
});

it("warns about sellers whose numbers prove little", () => {
	expect(describeSellers([{ sellerStats, testWallet: null }])).toBe("");
	const text = describeSellers([
		{ sellerStats: null, testWallet: null },
		{ sellerStats: { ...sellerStats, rounds: 29 }, testWallet: "test" },
		{ sellerStats: { ...sellerStats, calls: 0 }, testWallet: null },
	]);
	expect(text).toContain("No history in rounds of this kind: 1 of them.");
	expect(text).toContain(
		"Fewer than 30 rounds or calls, which proves little: 2 of them.",
	);
	expect(text).toContain("forecasts made by a script: 1 of them.");
});
