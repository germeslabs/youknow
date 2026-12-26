import { feeds } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import { createSqliteHistoryStore } from "../adapters/sqlite-history-store";
import { createSqliteRoundStore } from "../adapters/sqlite-round-store";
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
