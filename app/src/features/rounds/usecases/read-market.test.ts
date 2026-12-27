import { feeds } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import { createSqliteHistoryStore } from "../adapters/sqlite-history-store";
import { createSqliteRoundStore } from "../adapters/sqlite-round-store";
import type { ReadMarketDeps } from "./read-market";
import { createMarketReader } from "./read-market";

const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const market = { chainId: 84532, market: address("a") };
const other = { chainId: 84532, market: address("d") };

it("shows a penalty only when the data of this market reaches the reveal deadline", async () => {
	const db = openDatabase();
	const insert = db.prepare(
		"INSERT INTO events VALUES (84532, ?, ?, 0, ?, 0, ?, '1', ?, ?, ?)",
	);
	const events: [string, string | null, string | null, object][] = [
		[
			"RoundOpened",
			null,
			null,
			{
				start: "100",
				end: "200",
				assets: feeds.slice(0, 1).map((feed) => feed.id),
				benchmark: `0x${"0".repeat(64)}`,
				revealWindow: "50",
				voidDelay: "300",
			},
		],
		[
			"ForecastCommitted",
			"1",
			address("1"),
			{
				seller: address("1"),
				commitHash: `0x${"7".repeat(64)}`,
				price: "1000000",
				collateral: "1600000",
				maxCopies: "1",
			},
		],
		["ForecastBought", "1", address("2"), { price: "1000000" }],
		[
			"RoundSettled",
			null,
			null,
			{
				outcomes: "1",
				settledAt: "210",
				revealDeadline: "260",
				startPrices: ["1"],
				endPrices: ["2"],
			},
		],
	];
	for (const [index, [name, entryId, account, data]] of events.entries())
		insert.run(
			market.market,
			index + 1,
			`0x${index + 1}`,
			name,
			entryId,
			account,
			JSON.stringify(data),
		);
	const catchUp = db.prepare(
		"INSERT OR REPLACE INTO cursors VALUES (84532, ?, 1, ?)",
	);
	/** A new reader each time, because one keeps its answer for a few seconds. */
	const read = async () => {
		const { rounds } = await createMarketReader(
			{
				// The other market never caught up.
				markets: [market, other],
				store: createSqliteRoundStore(db),
				history: createSqliteHistoryStore(db),
				hasEnvelope: async () => false,
			},
			{ now: () => new Date(262_000) },
		)();
		return rounds[0]?.entries[0];
	};
	catchUp.run(market.market, 259);
	expect(await read()).toMatchObject({
		score: null,
		purchases: [{ back: null }],
	});
	catchUp.run(market.market, 260);
	expect(await read()).toMatchObject({
		score: -1.6,
		purchases: [{ back: 2_600_000 }],
	});
});

it("counts a finished round again only when it has new events", async () => {
	const round = {
		...market,
		roundId: "1",
		position: { block: 1, logIndex: 0 },
		opened: {
			start: "100",
			end: "200",
			assets: [],
			benchmark: `0x${"0".repeat(64)}`,
			revealWindow: "50",
			voidDelay: "300",
		},
		openedTx: "0x1",
		settled: null,
		settledTx: null,
		isVoided: true,
		entryCount: 0,
		purchaseCount: 0,
	};
	let read = 0;
	let time = 200;
	const readMarket = createMarketReader(
		{
			markets: [market],
			store: {
				listRounds: async () => [round],
				listEntries: async () => {
					read++;
					return [];
				},
				getCaughtUpTo: async () => time,
			},
			history: { readTrades: async () => undefined },
			hasEnvelope: async () => false,
		} as unknown as ReadMarketDeps,
		{ now: () => new Date(time * 1000) },
	);
	const readAt = async (seconds: number) => {
		time = seconds;
		expect((await readMarket()).rounds).toHaveLength(1);
		return read;
	};
	expect(await readAt(210)).toBe(1);
	expect(await readAt(3800)).toBe(2);
	expect(await readAt(3810)).toBe(3);
	expect(await readAt(3820)).toBe(3);
	round.purchaseCount = 1;
	expect(await readAt(3830)).toBe(4);
	expect(await readAt(3840)).toBe(4);
	// A chain reorganization has replaced the cancellation.
	round.isVoided = false;
	expect(await readAt(3850)).toBe(5);
});

it("shows every purchase of a round with thousands of them", async () => {
	const db = openDatabase();
	const insert = db.prepare(
		"INSERT INTO events VALUES (84532, ?, ?, 0, ?, ?, ?, '1', ?, ?, ?)",
	);
	const add = (
		index: number,
		name: string,
		entry: string | null,
		data: object,
	) =>
		insert.run(
			market.market,
			Math.floor(index / 100) + 1,
			`0x${index}`,
			index % 100,
			name,
			entry,
			entry && `0x${String(index % 3000).padStart(40, "0")}`,
			JSON.stringify(data),
		);
	db.exec("BEGIN");
	insert.run(
		market.market,
		0,
		"0xa",
		0,
		"RoundOpened",
		null,
		null,
		JSON.stringify({
			start: "100",
			end: "200",
			assets: [],
			benchmark: `0x${"0".repeat(64)}`,
			revealWindow: "50",
			voidDelay: "300",
		}),
	);
	insert.run(
		market.market,
		0,
		"0xb",
		1,
		"ForecastCommitted",
		"1",
		address("1"),
		JSON.stringify({
			seller: address("1"),
			commitHash: `0x${"7".repeat(64)}`,
			price: "50000",
			collateral: "240000000",
			maxCopies: "3000",
		}),
	);
	for (let index = 0; index < 3000; index++)
		add(index, "ForecastBought", "1", { price: "50000" });
	for (let index = 3000; index < 6000; index++)
		add(index, "RefundClaimed", "1", { amount: "60000" });
	db.exec("COMMIT");

	const { rounds } = await createMarketReader(
		{
			markets: [market],
			store: createSqliteRoundStore(db),
			history: createSqliteHistoryStore(db),
			hasEnvelope: async () => false,
		},
		{ now: () => new Date(262_000) },
	)();
	const purchases = rounds[0]?.entries[0]?.purchases ?? [];
	expect(purchases).toHaveLength(3000);
	expect(purchases.every(({ back }) => back === 60_000)).toBe(true);
});
