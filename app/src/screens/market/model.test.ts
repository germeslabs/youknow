import { expect, it } from "vitest";
import type { MarketRound, MarketSnapshot } from "#/features/rounds";
import { isTooSure, lastCalls, shareByRound, sureOf, toMarket } from "./model";

const seller = "0x00000000000000000000000000000000000000a1";

const round = (roundId: string, probs: number[]): MarketRound => ({
	chainId: 84532,
	market: "0x00000000000000000000000000000000000000b1",
	roundId,
	kind: "demo",
	start: Number(roundId) * 600,
	end: Number(roundId) * 600 + 600,
	isSettled: true,
	isVoided: false,
	assets: [
		{ symbol: "ETH", startPrice: 1, endPrice: 2, up: true },
		{ symbol: "BTC", startPrice: 2, endPrice: 1, up: false },
	],
	entries: [
		{
			entryId: roundId,
			seller,
			price: 50_000,
			maxCopies: 5,
			envelopeReady: true,
			probs,
			score: 0,
			purchases: [],
		},
	],
});

const sellerOf = (rounds: MarketRound[]) => {
	const snapshot: MarketSnapshot = {
		now: 10_000,
		asOf: 10_000,
		isCut: false,
		rounds,
		testWallets: {},
	};
	return toMarket(snapshot).sellers[0];
};

it("counts right calls, also by coin", () => {
	const account = sellerOf([
		round("1", [7000, 6000]),
		round("2", [2000, 3000]),
	]);
	expect(account).toMatchObject({ calls: 4, rightCalls: 2, share: 50 });
	expect(account?.coins.get("ETH")).toEqual({ calls: 2, rightCalls: 1 });
	expect(account?.coins.get("BTC")).toEqual({ calls: 2, rightCalls: 1 });
});

it("takes 45 to 55% as no side", () => {
	const account = sellerOf([
		round("1", [4500, 5500]),
		round("2", [9500, 5600]),
	]);
	expect(account).toMatchObject({ calls: 2, rightCalls: 1 });
	expect(account?.coins.get("ETH")).toEqual({ calls: 1, rightCalls: 1 });
});

it("reads the last rounds with a call and how sure the seller was", () => {
	const account = sellerOf([
		round("3", [2000, 7000]),
		round("1", [7000, 3000]),
		round("2", [5000, 5000]),
		round("4", [6000, 5000]),
	]);
	if (!account) throw new Error("No seller");
	expect(
		lastCalls(account, 2).map(({ entry, calls, rightCalls }) => [
			entry.id,
			calls,
			rightCalls,
		]),
	).toEqual([
		["3", 2, 0],
		["4", 1, 1],
	]);
	// 80 and 70, 70 and 70, 60: the chances without a side do not count.
	expect(sureOf(account)).toBeCloseTo(70);
	expect(isTooSure(account, 75)).toBe(true);
	expect(isTooSure(account, 74)).toBe(false);
});

it("follows the share of right calls from round to round", () => {
	const account = sellerOf([
		round("2", [7000, 7000]),
		round("1", [7000, 3000]),
		round("3", [5000, 5000]),
		round("4", [2000, 7000]),
	]);
	if (!account) throw new Error("No seller");
	expect(shareByRound(account, 1)).toEqual([100, 75, 50]);
	expect(shareByRound(account, 4)).toEqual([75, 50]);
	expect(shareByRound(account, 7)).toEqual([]);
});
