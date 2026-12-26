import { feeds, hashForecast, testWalletAddresses } from "@youknow/shared";
import { beforeEach, expect, it, vi } from "vitest";
import {
	agent,
	entry,
	round,
	START,
	sold,
	startMarket,
} from "./support/mcp-market";

const buyer = agent.address.toLowerCase();

beforeEach(() => {
	vi.spyOn(console, "info").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
});

/** The agent bought one copy of entry 5, and the server has its forecast. */
async function startWithPurchase() {
	const market = await startMarket();
	const { addEvent } = market;
	addEvent("RoundOpened", null, {
		start: String(START),
		end: String(START + 3300n),
		revealWindow: "3600",
		voidDelay: "21600",
		benchmark: `0x${"0".repeat(64)}`,
		assets: feeds.slice(0, 3).map(({ id }) => id),
	});
	addEvent(
		"ForecastCommitted",
		"5",
		{
			seller: sold.seller,
			commitHash: hashForecast(sold),
			price: "1000000",
			collateral: "4800000",
			maxCopies: "3",
		},
		sold.seller,
	);
	addEvent("ForecastBought", "5", { price: "1000000" }, buyer);
	market.catchUp(market.chain.now);
	await market.application.submitEnvelope(sold);
	return market;
}

it("shows a seller by asset and a buyer with the results of their deals", async () => {
	const { call, chain, addEvent, catchUp } = await startWithPurchase();
	addEvent("RoundSettled", null, {
		outcomes: "1",
		settledAt: String(START + 3400n),
		revealDeadline: String(START + 7000n),
		startPrices: ["345012000000", "12000000000", "4935700000000"],
		endPrices: ["346000000000", "11950000000", "4900000000000"],
	});
	addEvent("ForecastRevealed", "5", {
		probs: ["6200", "4900", "3800"],
		score: "3653200000",
	});
	addEvent("RefundClaimed", "5", { amount: "634680" }, buyer);
	chain.now = START + 3500n;
	catchUp(chain.now);

	const seller = await call("get_account", { address: sold.seller });
	expect(seller).toMatchObject({
		summary:
			"Sold: entries 1, copies 1, result 0 USDC in 0 closed entries. As a seller it has fewer than 30 rounds or calls in some kind of rounds, which proves little.",
		testWallet: null,
		nextCursor: null,
		sellerStats: [
			{
				kind: "hour",
				rounds: 1,
				calls: 2,
				accuracy: 10_000,
				avgScorePercent: 36.532,
				assets: [
					{ asset: "BTC", calls: 1, higherCalls: 0, accuracy: 10_000 },
					{ asset: "SOL", calls: 0, higherCalls: 0, accuracy: null },
					{ asset: "ETH", calls: 1, higherCalls: 1, accuracy: 10_000 },
				],
			},
		],
		boughtStats: [],
		boughtFrom: [],
		deals: [{ side: "sold", entry, result: null }],
	});

	// The address as a wallet shows it, with capital letters.
	expect(await call("get_account", { address: agent.address })).toMatchObject({
		summary:
			"Bought: 1 for 1 USDC. Of 1 closed purchases 0 paid back more than their price, result −0.36532 USDC.",
		address: buyer,
		bought: {
			purchases: 1,
			closedPurchases: 1,
			averageCost: "365320",
			result: "-365320",
			sellers: 1,
		},
		sellerStats: [],
		boughtStats: [{ kind: "hour", assets: [{}, {}, {}] }],
		boughtFrom: [{ seller: sold.seller, purchases: 1, result: "-365320" }],
		deals: [
			{
				side: "bought",
				round,
				entry,
				seller: sold.seller,
				phase: "reveal",
				state: "revealed",
				forecast: [
					{ asset: "ETH", probability: 6200, endedHigher: true },
					{ asset: "SOL", probability: 4900, endedHigher: false },
					{ asset: "BTC", probability: 3800, endedHigher: false },
				],
				scorePercent: 36.532,
				result: "-365320",
			},
		],
	});
});

it.each([
	["open", START - 100n],
	["live", START + 100n],
	["awaiting", START + 3400n],
	["reveal", START + 3500n],
])(
	"does not show a forecast before its reveal, also not to its buyer: %s",
	async (phase, now) => {
		// A new market each time: the block time is kept for two seconds.
		const { call, chain, addEvent } = await startWithPurchase();
		chain.now = now;
		if (phase === "reveal")
			addEvent("RoundSettled", null, {
				outcomes: "1",
				settledAt: String(START + 3400n),
				revealDeadline: String(START + 7000n),
				startPrices: ["1", "1", "1"],
				endPrices: ["2", "1", "1"],
			});
		for (const address of [sold.seller, buyer]) {
			const account = await call("get_account", { address });
			expect(account.deals).toMatchObject([
				{
					phase,
					state: "sealed",
					forecast: null,
					scorePercent: null,
					result: null,
				},
			]);
			expect(JSON.stringify(account)).not.toContain("6200");
			expect(JSON.stringify(account)).not.toContain(sold.salt.slice(2));
		}
		const { summary } = await call("get_account", { address: sold.seller });
		expect(summary).toContain("no history that counts yet");
		expect(summary).not.toContain("pending");
	},
);

it("names our test wallets, as the address and as the seller of a deal", async () => {
	const { call, addEvent } = await startWithPurchase();
	const [wallet] = testWalletAddresses;
	addEvent(
		"ForecastCommitted",
		"6",
		{
			seller: wallet,
			commitHash: hashForecast(sold),
			price: "1000000",
			collateral: "1600000",
			maxCopies: "1",
		},
		wallet,
	);
	addEvent("ForecastBought", "6", { price: "1000000" }, buyer);
	addEvent("RefundClaimed", "6", { amount: "2600000" }, buyer);
	const account = await call("get_account", { address: wallet });
	expect(account.testWallet).toBe("youknow test seller");
	expect(account.summary).toContain("one of our own test wallets");
	const bought = await call("get_account", { address: buyer });
	expect(bought).toMatchObject({
		testWallet: null,
		bought: { compensation: "1600000", compensatedPurchases: 1 },
		deals: [
			{ testWallet: "youknow test seller", copiesSold: 1, result: "1600000" },
			{ testWallet: null, copiesSold: 1 },
		],
	});
});

it("says when an address never traded, and when that may not be true", async () => {
	const { call, chain, catchUp } = await startWithPurchase();
	const address = `0x${"9".repeat(40)}`;
	expect(await call("get_account", { address })).toMatchObject({
		summary: "We know no trades of this address.",
		deals: [],
		sellerStats: [],
	});
	catchUp(chain.now - 1000n);
	const old = await call("get_account", { address });
	expect(old.warning).toContain("old");
	expect(old.summary).toContain(old.warning);
	expect(
		(await call("get_account", { address: "0x12" })).error.message,
	).toContain("40 hexadecimal digits");
});

it("keeps a penalty pending until our data reaches the reveal deadline", async () => {
	const deadline = START + 7000n;
	for (const [asOf, state, scorePercent] of [
		[deadline - 8n, "sealed", null],
		[deadline, "unrevealed", -160],
	] as const) {
		const { call, chain, addEvent, catchUp } = await startWithPurchase();
		addEvent("RoundSettled", null, {
			outcomes: "1",
			settledAt: String(START + 3400n),
			revealDeadline: String(deadline),
			startPrices: ["1", "1", "1"],
			endPrices: ["2", "1", "1"],
		});
		chain.now = deadline + 2n;
		catchUp(asOf);
		for (const address of [sold.seller, buyer]) {
			const account = await call("get_account", { address });
			expect(account.warning).toBeUndefined();
			expect(account.deals).toMatchObject([
				{ phase: "closed", state, scorePercent },
			]);
			expect(account.summary.includes("pending")).toBe(state === "sealed");
		}
		const { entries } = await call("get_round", { round });
		expect(entries).toMatchObject([{ state, scorePercent }]);
	}
});

it("says what an asset was compared with", async () => {
	const { call, addEvent, chain } = await startMarket();
	const [eth, , btc] = feeds;
	addEvent("RoundOpened", null, {
		start: String(START),
		end: String(START + 3300n),
		revealWindow: "3600",
		voidDelay: "21600",
		benchmark: btc?.id,
		assets: [eth?.id],
	});
	const committed = {
		seller: sold.seller,
		commitHash: hashForecast(sold),
		price: "1000000",
		collateral: "4800000",
		maxCopies: "3",
	};
	addEvent("ForecastCommitted", "5", committed, sold.seller);
	addEvent("RoundSettled", null, {
		outcomes: "0",
		settledAt: String(START + 3400n),
		revealDeadline: String(START + 7000n),
		startPrices: ["100", "100"],
		endPrices: ["105", "110"],
	});
	addEvent("ForecastRevealed", "5", { probs: ["6200"], score: "0" });
	chain.now = START + 3500n;
	const { deals } = await call("get_account", { address: sold.seller });
	expect(deals).toMatchObject([
		{ benchmark: "BTC", forecast: [{ asset: "ETH", endedHigher: false }] },
	]);
});

it("names a test wallet that has not traded", async () => {
	const { call } = await startWithPurchase();
	const [address] = testWalletAddresses;
	const { summary } = await call("get_account", { address });
	expect(summary).toContain("one of our own test wallets");
	expect(summary).toContain("We know no trades of this address.");
});

it("gives every deal once over several pages, and the totals on each", async () => {
	const { call, addEvent } = await startWithPurchase();
	for (let id = 6; id < 66; id++) {
		const seller = `0x${String(id).padStart(40, "0")}`;
		addEvent(
			"ForecastCommitted",
			String(id),
			{
				seller,
				commitHash: hashForecast(sold),
				price: "2000000",
				collateral: "9600000",
				maxCopies: "3",
			},
			seller,
		);
		addEvent("ForecastBought", String(id), { price: "2000000" }, buyer);
	}
	const first = await call("get_account", { address: buyer });
	const second = await call("get_account", {
		address: buyer,
		cursor: first.nextCursor,
	});
	expect(second.nextCursor).toBeNull();
	expect(second.bought).toEqual(first.bought);
	expect(first.bought.purchases).toBe(61);
	const seen = [...first.deals, ...second.deals].map(
		(deal: { entry: string }) => deal.entry,
	);
	expect([seen.length, new Set(seen).size]).toEqual([61, 61]);
});
