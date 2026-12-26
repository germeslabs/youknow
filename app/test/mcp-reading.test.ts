import { feeds, hashForecast } from "@youknow/shared";
import { beforeEach, expect, it, vi } from "vitest";
import {
	agent,
	entry,
	round,
	START,
	sold,
	startMarket,
} from "./support/mcp-market";

beforeEach(() => {
	vi.spyOn(console, "info").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
});

/** Round 1 with entry 5, which has one of three copies sold. */
async function startWithRound() {
	const market = await startMarket();
	market.addEvent("RoundOpened", null, {
		start: String(START),
		end: String(START + 3300n),
		revealWindow: "3600",
		voidDelay: "21600",
		benchmark: `0x${"0".repeat(64)}`,
		assets: feeds.map(({ id }) => id),
	});
	market.addEvent("ForecastCommitted", "5", {
		seller: sold.seller,
		commitHash: hashForecast(sold),
		price: "1000000",
		collateral: "4800000",
		maxCopies: "3",
	});
	market.addEvent("ForecastBought", "5", {});
	market.catchUp(market.chain.now);
	await market.application.submitEnvelope(sold);
	return market;
}

it("leads an agent from the list of rounds to an order", async () => {
	const { call } = await startWithRound();

	const list = await call("list_rounds", {});
	expect(list).toMatchObject({
		summary: "1 open or live round here.",
		now: 5000,
		asOf: 5000,
		nextCursor: null,
		rounds: [
			{
				round,
				kind: "hour",
				phase: "open",
				start: Number(START),
				benchmark: "USD",
				assets: [
					{ asset: "ETH", startPrice: null, endedHigher: null },
					{ asset: "SOL" },
				],
				entryCount: 1,
				purchaseCount: 1,
			},
		],
	});

	const details = await call("get_round", { round: list.rounds[0].round });
	expect(details).toMatchObject({
		round,
		entries: [
			{
				entry,
				copiesLeft: 2,
				isForSale: true,
				forecast: null,
				state: "sealed",
			},
		],
	});
	// The server knows this forecast, and nobody has paid for it here.
	expect(JSON.stringify(details)).not.toContain("6200");
	expect(JSON.stringify(details)).not.toContain(sold.salt.slice(2));

	const order = await call("prepare_buy", {
		entry: details.entries[0].entry,
		buyer: agent.address,
	});
	expect(order.state).toBe("sign");
});

it("shows results, forecasts and scores after the reveal", async () => {
	const { call, chain, addEvent } = await startWithRound();
	addEvent("RoundSettled", null, {
		outcomes: "1",
		settledAt: String(START + 3400n),
		revealDeadline: String(START + 7000n),
		startPrices: ["345012000000", "12000000000"],
		endPrices: ["346000000000", "11950000000"],
	});
	addEvent("ForecastRevealed", "5", {
		probs: ["6200", "4900"],
		score: "2715000000",
	});
	chain.now = START + 3500n;

	expect((await call("list_rounds", {})).rounds).toEqual([]);
	expect((await call("list_rounds", { phase: "reveal" })).rounds).toHaveLength(
		1,
	);
	expect(await call("get_round", { round })).toMatchObject({
		phase: "reveal",
		assets: [
			{ startPrice: "3450.12", endPrice: "3460", endedHigher: true },
			{ startPrice: "120", endPrice: "119.5", endedHigher: false },
		],
		entries: [
			{
				isForSale: false,
				state: "revealed",
				forecast: [
					{ asset: "ETH", probability: 6200 },
					{ asset: "SOL", probability: 4900, isUnsure: true },
				],
				scorePercent: 27.15,
			},
		],
	});
});

it.each([
	[30n, true],
	[29n, false],
	[1n, false],
])(
	"%s seconds before the start: for sale is %s, as in the order",
	async (left, isForSale) => {
		const { call, chain } = await startWithRound();
		chain.now = START - left;

		const { entries } = await call("get_round", { round });
		expect(entries[0].isForSale).toBe(isForSale);
		const order = await call("prepare_buy", { entry, buyer: agent.address });
		expect(order.error?.code).toBe(isForSale ? undefined : "payments.too_late");
	},
);

it("does not pass off missing or old data as an empty market", async () => {
	const { call, chain, catchUp } = await startMarket();
	expect(await call("list_rounds", {})).toMatchObject({
		rounds: [],
		asOf: null,
		warning: expect.stringContaining("incomplete"),
	});

	catchUp(chain.now - 1000n);
	const { summary, warning } = await call("list_rounds", {});
	expect(warning).toContain("old");
	expect(summary).toContain(warning);
});

it("names what it does not know", async () => {
	const { call } = await startWithRound();
	expect(
		await call("get_round", { round: round.replace(/1$/, "9") }),
	).toMatchObject({ error: { code: "rounds.unknown_round" } });
	expect((await call("list_rounds", { cursor: "12" })).error.message).toContain(
		"Copy nextCursor",
	);
});
