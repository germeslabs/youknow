import { expect, it } from "vitest";
import type { MarketRound, MarketSnapshot } from "#/features/rounds";
import { toMarket } from "./model";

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

it("counts right calls and how sure the seller was, also by coin", () => {
	const account = sellerOf([
		round("1", [7000, 6000]),
		round("2", [2000, 3000]),
	]);
	expect(account).toMatchObject({ calls: 4, rightCalls: 2, share: 50 });
	expect(account?.sure).toBeCloseTo((70 + 60 + 80 + 70) / 4);
	expect(account?.coins.get("ETH")).toEqual({ calls: 2, rightCalls: 1 });
	expect(account?.coins.get("BTC")).toEqual({ calls: 2, rightCalls: 1 });
});

it("takes 45 to 55% as no side and counts a chance only up to 80%", () => {
	const account = sellerOf([
		round("1", [4500, 5500]),
		round("2", [9500, 5600]),
	]);
	expect(account).toMatchObject({ calls: 2, rightCalls: 1 });
	expect(account?.sure).toBeCloseTo((80 + 56) / 2);
});
