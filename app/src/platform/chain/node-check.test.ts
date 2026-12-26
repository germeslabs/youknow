import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import type { StoredEvent } from "#/core/ports/node-check";
import { createNodeCheck } from "./node-check";

const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const market = { chainId: 84532, market: address("a") };

it("knows a round, an entry and a purchase that the worker has seen", async () => {
	const db = openDatabase();
	const insert = db.prepare(
		"INSERT INTO events VALUES (84532, ?, 1, 0, ?, 0, ?, '1', ?, ?, '{}')",
	);
	insert.run(market.market, "0x1", "RoundOpened", null, null);
	insert.run(market.market, "0x2", "ForecastBought", "5", address("1"));
	const check = createNodeCheck(db);

	for (const seen of [
		{ name: "RoundOpened", roundId: 1n },
		{ name: "ForecastBought", entryId: 5n, account: address("1") },
	] satisfies Partial<StoredEvent>[])
		await expect(check({ ...market, ...seen })).rejects.toMatchObject({
			kind: "unavailable",
			code: "chain.behind",
		});
	for (const unknown of [
		{ name: "RoundOpened", roundId: 2n },
		{ name: "RoundOpened", roundId: 1n, market: address("b") },
		{ name: "RoundOpened", roundId: 1n, chainId: 1 },
		{ name: "ForecastCommitted", entryId: 5n },
		{ name: "ForecastBought", entryId: 5n, account: address("2") },
	] satisfies Partial<StoredEvent>[])
		await check({ ...market, ...unknown });
});
