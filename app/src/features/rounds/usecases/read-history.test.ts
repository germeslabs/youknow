import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { feeds } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it, onTestFinished } from "vitest";
import { createSqliteHistoryStore } from "../adapters/sqlite-history-store";
import { createSqliteRoundStore } from "../adapters/sqlite-round-store";
import { getAccount, getStats, getTrades } from "../api/get-rounds";
import type { Position } from "../domain/round";
import { createStatsReader, listTrades, readAccount } from "./read-history";

const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const market = { chainId: 84532, market: address("a") };
const other = { chainId: 84532, market: address("d") };
const [seller, buyer, second] = [address("1"), address("2"), address("3")];
const testSeller = "0x7430adafcaf53b3a4d988e4f009fc4830d0e36a8";
const id = { ...market, roundId: 1n };

function setup(markets = [market], db = openDatabase()) {
	const insert = db.prepare(
		"INSERT INTO events VALUES (84532, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)",
	);
	let block = 0;
	/** Stored like the worker does it: integers are decimal strings. The block time is the block plus 1000. */
	const add = (
		name: string,
		roundId: number,
		entryId: number | null,
		account: string | null,
		data: object = {},
		from: string = market.market,
	) => {
		block++;
		insert.run(
			from,
			block,
			block + 1000,
			`0x${block}`,
			name,
			String(roundId),
			entryId === null ? null : String(entryId),
			account,
			JSON.stringify(data),
		);
	};
	const clock = { ms: 0, now: () => new Date(clock.ms) };
	const deps = {
		markets,
		store: createSqliteRoundStore(db),
		history: createSqliteHistoryStore(db),
		loadNow: async () => 500n,
	};
	return {
		db,
		deps,
		clock,
		add,
		open: (roundId: number, from?: string) =>
			add(
				"RoundOpened",
				roundId,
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
				from,
			),
		settle: (roundId: number, from?: string) =>
			add(
				"RoundSettled",
				roundId,
				null,
				null,
				{
					outcomes: "1",
					settledAt: "210",
					revealDeadline: "260",
					startPrices: ["1"],
					endPrices: ["2"],
				},
				from,
			),
		commit: (
			roundId: number,
			entryId: number,
			by: string,
			copies: number,
			from?: string,
		) =>
			add(
				"ForecastCommitted",
				roundId,
				entryId,
				by,
				{
					seller: by,
					commitHash: `0x${"7".repeat(64)}`,
					price: "1000000",
					collateral: String(1_600_000 * copies),
					maxCopies: String(copies),
				},
				from,
			),
		buy: (roundId: number, entryId: number, by: string, from?: string) =>
			add("ForecastBought", roundId, entryId, by, { price: "1000000" }, from),
		pay: (
			name: "RefundClaimed" | "PayoutClaimed",
			entryId: number,
			to: string,
			amount: number,
			roundId = 1,
		) => add(name, roundId, entryId, to, { amount: String(amount) }),
	};
}

/** Entry 1 was 80% sure and right, two of three copies were sold. Entry 2 of our test wallet was never revealed. */
function setupTraded() {
	const base = setup();
	const { add, open, commit, buy, settle, pay } = base;
	open(1);
	commit(1, 1, seller, 3);
	commit(1, 2, testSeller, 1);
	buy(1, 1, buyer);
	buy(1, 1, second);
	buy(1, 2, buyer);
	settle(1);
	add("ForecastRevealed", 1, 1, seller, {
		probs: ["8000"],
		score: "8560000000",
	});
	pay("RefundClaimed", 1, buyer, 144_000);
	pay("PayoutClaimed", 1, seller, 4_800_000 + 2 * 856_000);
	add("MarkedUnrevealed", 1, 2, testSeller);
	pay("RefundClaimed", 2, buyer, 2_600_000);
	return base;
}

it("lists the sales, purchases and payouts of a round, newest first", async () => {
	const { deps, open, commit } = setupTraded();
	open(2);
	commit(2, 3, seller, 1);
	const { items, nextCursor, now } = await listTrades(deps, id);
	expect(now).toBe(500);
	expect(
		items.map(({ kind, entryId, account, amount }) => [
			kind,
			entryId,
			account,
			amount,
		]),
	).toEqual([
		["refund", "2", buyer, "2600000"],
		["payout", "1", seller, "6512000"],
		["refund", "1", buyer, "144000"],
		["purchase", "2", buyer, "1000000"],
		["purchase", "1", second, "1000000"],
		["purchase", "1", buyer, "1000000"],
		["sale", "2", testSeller, "1600000"],
		["sale", "1", seller, "4800000"],
	]);
	expect(items.at(-1)).toEqual({
		kind: "sale",
		entryId: "1",
		account: seller,
		amount: "4800000",
		time: 1002,
		txHash: "0x2",
		testWallet: null,
	});
	expect(items.at(-2)?.testWallet).toBe("youknow test seller");
	expect(nextCursor).toBeNull();
});

it("knows only the rounds of the markets we serve", async () => {
	const { deps } = setupTraded();
	await expect(listTrades(deps, { ...id, roundId: 9n })).rejects.toMatchObject({
		code: "rounds.unknown_round",
	});
	await expect(
		listTrades(deps, { ...other, roundId: 1n }),
	).rejects.toMatchObject({ code: "rounds.unknown_market" });
});

it("shows what a buyer paid, got back and is still waiting for", async () => {
	const { deps } = setupTraded();
	const account = await readAccount(deps, buyer);
	expect(account.totals).toEqual({
		seller: { entries: 0, copiesSold: 0, closedEntries: 0, result: "0" },
		buyer: {
			purchases: 2,
			spent: "2000000",
			closedPurchases: 2,
			compensatedPurchases: 1,
			refunded: "2744000",
			compensation: "1600000",
			result: "744000",
			averageCost: "-372000",
			sellers: 2,
		},
	});
	expect(account.boughtFrom).toEqual([
		{
			seller,
			testWallet: null,
			purchases: 1,
			spent: "1000000",
			closedPurchases: 1,
			compensatedPurchases: 0,
			refunded: "144000",
			compensation: "0",
			result: "-856000",
			averageCost: "856000",
		},
		{
			seller: testSeller,
			testWallet: "youknow test seller",
			purchases: 1,
			spent: "1000000",
			closedPurchases: 1,
			compensatedPurchases: 1,
			refunded: "2600000",
			compensation: "1600000",
			result: "1600000",
			averageCost: "-1600000",
		},
	]);
	expect(account).toMatchObject({
		address: buyer,
		testWallet: null,
		sellerStats: [],
		now: 500,
		deals: [
			{
				side: "bought",
				time: 1006,
				txHash: "0x6",
				result: "1600000",
				paidTx: "0x12",
				round: { roundId: "1", phase: "closed" },
				entry: {
					entryId: "2",
					state: "unrevealed",
					seller: testSeller,
					testWallet: "youknow test seller",
				},
			},
			{
				side: "bought",
				result: "-856000",
				entry: { entryId: "1", testWallet: null },
			},
		],
	});
	const waiting = await readAccount(deps, second);
	expect(waiting.totals.buyer).toMatchObject({
		purchases: 1,
		spent: "1000000",
		closedPurchases: 0,
		compensatedPurchases: 0,
		result: "0",
		averageCost: null,
	});
	expect(waiting.deals).toMatchObject([{ result: null, paidTx: null }]);
});

it("shows what a seller earned, also when nothing was left to pay out", async () => {
	const { deps, open, commit } = setupTraded();
	const good = await readAccount(deps, seller);
	expect(good.totals.seller).toEqual({
		entries: 1,
		copiesSold: 2,
		closedEntries: 1,
		result: "1712000",
	});
	expect(good.sellerStats).toMatchObject([
		{ kind: "demo", rounds: 1, soldRounds: 1, accuracy: 10_000 },
	]);
	expect(good.deals).toMatchObject([
		{ side: "sold", result: "1712000", entry: { score: "8560000000" } },
	]);
	const bad = await readAccount(deps, testSeller);
	expect(bad.testWallet).toBe("youknow test seller");
	expect(bad.totals.seller).toMatchObject({
		closedEntries: 1,
		result: "-1600000",
	});
	expect(bad.deals).toMatchObject([{ result: "-1600000", paidTx: null }]);

	open(2);
	commit(2, 3, seller, 1);
	const again = await readAccount(deps, seller);
	expect(again.totals.seller).toMatchObject({ entries: 2, closedEntries: 1 });
	expect(again.deals[0]).toMatchObject({ result: null });
});

it("counts every other ending of an entry", async () => {
	const { deps, open, commit, buy, add, pay } = setup();
	const resultOf = async (entryId: string, who = seller) => {
		const { deals } = await readAccount(deps, who);
		const deal = deals.find(
			({ side, entry }) => side === "sold" && entry.entryId === entryId,
		);
		return [deal?.result, deal?.paidTx];
	};
	open(1);
	// Not revealed with two of three copies sold: final when marked, the rest of the deposit comes back later.
	commit(1, 1, seller, 3);
	buy(1, 1, buyer);
	buy(1, 1, second);
	expect(await resultOf("1")).toEqual([null, null]);
	add("MarkedUnrevealed", 1, 1, seller);
	expect(await resultOf("1")).toEqual(["-3200000", null]);
	pay("PayoutClaimed", 1, seller, 1_600_000);
	expect(await resultOf("1")).toEqual(["-3200000", "0x6"]);
	// Never sold.
	commit(1, 2, second, 1);
	pay("PayoutClaimed", 2, second, 1_600_000);
	expect(await resultOf("2", second)).toEqual(["0", "0x8"]);
	// The seller bought their own copy and did not reveal, and the payout of zero was claimed.
	commit(1, 3, testSeller, 1);
	buy(1, 3, testSeller);
	add("MarkedUnrevealed", 1, 3, testSeller);
	pay("PayoutClaimed", 3, testSeller, 0);
	pay("RefundClaimed", 3, testSeller, 2_600_000);
	expect(await resultOf("3", testSeller)).toEqual(["-1600000", "0x12"]);
	const { totals } = await readAccount(deps, testSeller);
	expect([totals.seller.result, totals.buyer.result]).toEqual([
		"-1600000",
		"1600000",
	]);
	// A voided round returns everything.
	open(2);
	commit(2, 4, buyer, 1);
	buy(2, 4, second);
	add("RoundVoided", 2, null, null);
	pay("PayoutClaimed", 4, buyer, 1_600_000, 2);
	pay("RefundClaimed", 4, second, 1_000_000, 2);
	expect((await resultOf("4", buyer))[0]).toBe("0");
	expect((await readAccount(deps, second)).deals[0]).toMatchObject({
		result: "0",
		round: { phase: "voided" },
	});
	// A voided purchase is closed and cost nothing, but nobody paid a compensation for it.
	const voided = (await readAccount(deps, second)).boughtFrom.find(
		(from) => from.seller === buyer,
	);
	expect(voided).toMatchObject({
		closedPurchases: 1,
		compensatedPurchases: 0,
		averageCost: "0",
	});
	const { withoutTestWallets } = await deps.history.getStats(
		[market],
		[testSeller],
	);
	expect(withoutTestWallets).toMatchObject({
		closedPurchases: 1,
		compensatedPurchases: 0,
	});
});

it("groups purchases by seller over all markets, the most frequent first", async () => {
	const { deps, open, commit, buy } = setup([market, other]);
	open(1);
	open(1, other.market);
	commit(1, 1, seller, 1);
	buy(1, 1, buyer);
	commit(1, 1, second, 1, other.market);
	buy(1, 1, buyer, other.market);
	commit(1, 2, second, 1);
	buy(1, 2, buyer);
	const { boughtFrom } = await readAccount(deps, buyer);
	expect(
		boughtFrom.map(({ seller, purchases, spent }) => [
			seller,
			purchases,
			spent,
		]),
	).toEqual([
		[second, 2, "2000000"],
		[seller, 1, "1000000"],
	]);
});

it("shows how the bought forecasts did by asset", async () => {
	const { deps, open, commit, buy, add } = setupTraded();
	// Not known yet, so it does not count.
	open(2);
	commit(2, 3, seller, 1);
	buy(2, 3, buyer);
	expect((await readAccount(deps, buyer)).boughtStats).toEqual([
		{
			kind: "demo",
			assets: [
				{
					feedId: feeds[0]?.id,
					symbol: "ETH",
					forecasts: 2,
					calls: 1,
					higherCalls: 1,
					accuracy: 10_000,
					confidence: 8000,
					avgScore: "-3720000000",
				},
			],
		},
	]);
	const sold = await readAccount(deps, seller);
	expect(sold.boughtStats).toEqual([]);
	expect(sold.sellerStats[0]?.assets).toMatchObject([
		{ symbol: "ETH", forecasts: 1, avgScore: "8560000000" },
	]);
	// A purchase in a round that we never saw opened. Its deal fails, so it must be on another page.
	add("ForecastCommitted", 9, 9, seller, { seller });
	add("ForecastBought", 9, 9, buyer, { price: "1000000" });
	const { pastPurchases } = await deps.history.readAccount(
		[market],
		buyer,
		{ after: { block: 17, logIndex: 0 }, limit: 50 },
		200,
	);
	expect(pastPurchases).toHaveLength(3);
});

it("checks the reveal of each deal against its own market", async () => {
	const { db, deps, open, commit, settle } = setup([market, other]);
	for (const { market: from } of [market, other]) {
		open(1, from);
		commit(1, 1, seller, 1, from);
		settle(1, from);
	}
	const catchUp = db.prepare("INSERT INTO cursors VALUES (84532, ?, 1, ?)");
	catchUp.run(market.market, 260);
	catchUp.run(other.market, 259);
	const { deals } = await readAccount(deps, seller);
	expect(deals.map(({ entry }) => [entry.market, entry.state])).toEqual([
		[other.market, "sealed"],
		[market.market, "unrevealed"],
	]);
});

it("does not count a marked entry of a round without a result", async () => {
	const { deps, open, commit, buy, settle, add } = setup();
	open(1);
	commit(1, 1, seller, 1);
	buy(1, 1, buyer);
	add("MarkedUnrevealed", 1, 1, seller);
	const read = async () => [
		(await readAccount(deps, seller)).sellerStats.length,
		(await readAccount(deps, buyer)).boughtStats.length,
	];
	expect(await read()).toEqual([0, 0]);
	settle(1);
	expect(await read()).toEqual([1, 1]);
});

it("counts the newest 200 purchases by asset, and no miss that only our delay explains", async () => {
	const { deps, open, commit, buy, settle, add } = setup();
	open(1);
	settle(1);
	open(2);
	settle(2);
	// The two oldest purchases were of wrong forecasts, all others of right ones.
	for (let entry = 1; entry <= 201; entry++) {
		commit(1, entry, seller, 1);
		buy(1, entry, buyer);
		const probs = [entry <= 2 ? "2000" : "8000"];
		add("ForecastRevealed", 1, entry, seller, { probs, score: "0" });
	}
	const read = async () =>
		(await readAccount(deps, buyer)).boughtStats[0]?.assets;
	expect(await read()).toMatchObject([{ forecasts: 200, accuracy: 9_950 }]);
	// A reorganization can leave a purchase in the database twice. It takes one place of the 200.
	buy(1, 201, buyer);
	expect(await read()).toMatchObject([{ forecasts: 200, accuracy: 9_950 }]);
	// The deadline has passed, but our data is not complete up to it.
	commit(2, 202, seller, 1);
	buy(2, 202, buyer);
	expect(await read()).toMatchObject([{ forecasts: 199 }]);
});

it("serves the first page when an older purchase has no commit event", async () => {
	const { deps, open, commit, buy, pay } = setup();
	for (let id = 1; id <= 52; id++) {
		open(id);
		if (id !== 1) commit(id, id, seller, 1);
		buy(id, id, buyer);
	}
	pay("RefundClaimed", 1, buyer, 2_600_000);
	const response = await getAccount(
		{
			checkRate: () => {},
			readAccount: (address, cursor) => readAccount(deps, address, cursor),
		},
		new Request("http://localhost/"),
		Promise.resolve({ address: buyer }),
	);
	expect(response.status).toBe(200);
	const { deals, totals, boughtFrom } = await response.json();
	expect(deals).toHaveLength(50);
	expect(totals.buyer).toMatchObject({
		purchases: 52,
		spent: "52000000",
		compensatedPurchases: 1,
		sellers: 1,
	});
	// The seller of the first purchase is unknown, so it is only in the totals.
	expect(boughtFrom).toMatchObject([
		{ seller, purchases: 51, compensatedPurchases: 0 },
	]);
});

it("stays fast when one entry has thousands of buyers", async () => {
	const { deps, open, commit, buy, pay } = setup();
	open(1);
	commit(1, 1, seller, 3000);
	for (let index = 0; index < 3000; index++) {
		const who = `0x${String(index).padStart(40, "0")}`;
		buy(1, 1, who);
		pay("RefundClaimed", 1, who, 2_600_000);
	}
	const start = performance.now();
	const { all } = await deps.history.getStats([market], []);
	expect(all).toMatchObject({ buyers: 3000, compensation: "4800000000" });
	// It took about 10 seconds when every refund was looked for among all events of the entry.
	expect(performance.now() - start).toBeLessThan(1000);
});

it("has an empty history for an address that never traded", async () => {
	const { deps } = setupTraded();
	const nobody = await readAccount(deps, address("9"));
	expect(nobody).toMatchObject({
		deals: [],
		sellerStats: [],
		boughtFrom: [],
		nextCursor: null,
	});
	expect(nobody.totals.buyer.spent).toBe("0");
	expect(await readAccount({ ...deps, markets: [] }, seller)).toMatchObject({
		deals: [],
		now: null,
		asOf: null,
	});
});

it("adds up all markets we serve and leaves out the others", async () => {
	const { deps, open, commit, buy } = setup([market, other]);
	for (const { market: from } of [market, other, { market: address("e") }]) {
		open(1, from);
		commit(1, 1, seller, 1, from);
		buy(1, 1, seller, from);
	}
	const { totals, deals } = await readAccount(deps, seller);
	expect(totals.seller.entries).toBe(2);
	expect(totals.buyer.spent).toBe("2000000");
	// Newest first over both markets and both sides.
	expect(deals.map(({ side, entry }) => [side, entry.market])).toEqual([
		["bought", other.market],
		["sold", other.market],
		["bought", market.market],
		["sold", market.market],
	]);
	const stats = await createStatsReader(deps, { now: () => new Date(0) })();
	expect(stats).toMatchObject({ rounds: 2, all: { purchases: 2, sellers: 1 } });
});

it("does not mix entries with the same number in two markets", async () => {
	const { deps, open, commit, buy, pay } = setup([market, other]);
	open(1);
	open(1, other.market);
	commit(1, 1, testSeller, 1);
	commit(1, 1, seller, 1, other.market);
	buy(1, 1, buyer);
	buy(1, 1, buyer, other.market);
	pay("RefundClaimed", 1, buyer, 2_600_000);
	const stats = await deps.history.getStats([market, other], [testSeller]);
	expect(stats).toMatchObject({
		all: { purchases: 2, compensation: "1600000" },
		withoutTestWallets: { purchases: 1, compensation: "0" },
	});
	const { totals } = await readAccount(deps, buyer);
	expect(totals.buyer).toMatchObject({ purchases: 2, closedPurchases: 1 });
});

it("gives long lists in pages without a gap or a repeat", async () => {
	const { deps, open, commit, buy } = setup();
	open(1);
	for (let entry = 1; entry <= 60; entry++) {
		commit(1, entry, entry % 2 ? seller : second, 1);
		buy(1, entry, entry % 2 ? second : seller);
	}
	const readAll = async (
		read: (cursor?: Position) => Promise<{
			keys: string[];
			nextCursor: Position | null;
		}>,
	) => {
		const keys: string[] = [];
		let cursor: Position | undefined;
		do {
			const page = await read(cursor);
			keys.push(...page.keys);
			cursor = page.nextCursor ?? undefined;
		} while (cursor);
		return [keys.length, new Set(keys).size];
	};
	const trades = await readAll(async (cursor) => {
		const { items, nextCursor } = await listTrades(deps, id, cursor);
		expect(items.length).toBeLessThanOrEqual(50);
		return { keys: items.map(({ txHash }) => txHash), nextCursor };
	});
	expect(trades).toEqual([120, 120]);
	const deals = await readAll(async (cursor) => {
		const page = await readAccount(deps, seller, cursor);
		expect(page.totals.seller.entries).toBe(30);
		return {
			keys: page.deals.map(({ txHash }) => txHash),
			nextCursor: page.nextCursor,
		};
	});
	expect(deals).toEqual([60, 60]);
});

it("counts the whole market, and separately without our test wallets", async () => {
	const { deps, clock } = setupTraded();
	const readStats = createStatsReader(deps, clock);
	expect(await readStats()).toEqual({
		rounds: 1,
		settledRounds: 1,
		all: {
			entries: 2,
			sellers: 2,
			purchases: 3,
			buyers: 2,
			volume: "3000000",
			closedPurchases: 2,
			compensatedPurchases: 1,
			averageCost: "-372000",
			compensation: "1600000",
		},
		// The purchase from our test seller is not here, although its buyer is a stranger.
		withoutTestWallets: {
			entries: 1,
			sellers: 1,
			purchases: 2,
			buyers: 2,
			volume: "2000000",
			closedPurchases: 1,
			compensatedPurchases: 0,
			averageCost: "856000",
			compensation: "0",
		},
		asOf: null,
	});
});

/**
 * Two connections to one file, like the site and the worker. `onRead` runs after every read of the history store, so it
 * can save something in the middle of an answer.
 */
function setupWithWorker(onRead: (sql: string) => void) {
	const directory = mkdtempSync(join(tmpdir(), "youknow-history-"));
	const path = join(directory, "test.sqlite");
	const base = setup([market], openDatabase(path));
	const site = openDatabase(path);
	const watched = new Proxy(site, {
		get: (target, key) => {
			if (key !== "prepare") {
				const value = Reflect.get(target, key, target);
				return typeof value === "function" ? value.bind(target) : value;
			}
			return (sql: string) => {
				const statement = target.prepare(sql);
				type Input = Parameters<typeof statement.all>;
				const after = <Result>(result: Result) => {
					onRead(sql);
					return result;
				};
				return {
					all: (...input: Input) => after(statement.all(...input)),
					get: (...input: Input) => after(statement.get(...input)),
				};
			};
		},
	});
	onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
	return {
		...base,
		worker: base.db,
		deps: { ...base.deps, history: createSqliteHistoryStore(watched) },
	};
}

it("does not mix two states of the database when the worker saves in between", async () => {
	let entry = 1;
	let isTrading = false;
	const base = setupWithWorker(() => {
		if (!isTrading) return;
		entry++;
		base.commit(1, entry, seller, 1);
		base.buy(1, entry, buyer);
	});
	base.open(1);
	base.commit(1, 1, seller, 1);
	base.buy(1, 1, buyer);
	isTrading = true;
	const account = await readAccount(base.deps, buyer);
	expect(account.deals).toHaveLength(1);
	expect(account.totals.buyer.purchases).toBe(1);
	const saved = entry;
	expect(saved).toBeGreaterThan(1);
	const { all } = await base.deps.history.getStats([market], []);
	expect([all.entries, all.purchases]).toEqual([saved, saved]);
	expect(entry).toBeGreaterThan(saved);
});

it("does not show the entry of another seller that took the same number", async () => {
	let isReplaced = false;
	const base = setupWithWorker((sql) => {
		if (isReplaced || !sql.includes("'sold' AS side")) return;
		isReplaced = true;
		base.worker.exec("DELETE FROM events WHERE name = 'ForecastCommitted'");
		base.commit(1, 1, second, 1);
	});
	base.open(1);
	base.commit(1, 1, seller, 1);
	const { deals } = await readAccount(base.deps, seller);
	expect(isReplaced).toBe(true);
	expect(deals).toMatchObject([
		{ txHash: "0x2", entry: { seller, committedTx: "0x2" } },
	]);
	expect((await readAccount(base.deps, seller)).deals).toEqual([]);
});

it("reads whether a forecast can be delivered together with the deal", async () => {
	let isSaving = false;
	const saveEnvelope = (by: string) =>
		base.worker
			.prepare(
				"INSERT INTO envelopes VALUES (84532, ?, ?, '1', ?, '[]', '0x', 0)",
			)
			.run(market.market, `0x${"7".repeat(64)}`, by);
	const base = setupWithWorker(() => {
		if (!isSaving) return;
		isSaving = false;
		base.buy(1, 1, second);
		saveEnvelope(seller);
	});
	base.open(1);
	base.commit(1, 1, seller, 3);
	base.commit(1, 2, second, 3);
	base.buy(1, 1, buyer);
	base.buy(1, 2, buyer);
	base.open(2);
	base.commit(2, 3, seller, 3);
	base.buy(2, 3, buyer);
	const read = async () =>
		(await readAccount(base.deps, buyer)).deals.map(({ entry }) => [
			entry.entryId,
			entry.sold,
			entry.envelopeReady,
		]);
	isSaving = true;
	expect(await read()).toEqual([
		["3", 1, false],
		["2", 1, false],
		["1", 1, false],
	]);
	// All three have the same hash, but the envelope is for the seller and the round of entry 1.
	expect(await read()).toEqual([
		["3", 1, false],
		["2", 1, false],
		["1", 2, true],
	]);
});

it("shows the trades of a round or no round, never an empty round that had trades", async () => {
	let isRemoving = false;
	const base = setupWithWorker(() => {
		if (isRemoving) base.worker.exec("DELETE FROM events");
	});
	base.open(1);
	base.commit(1, 1, seller, 1);
	isRemoving = true;
	expect((await listTrades(base.deps, id)).items).toHaveLength(1);
	await expect(listTrades(base.deps, id)).rejects.toMatchObject({
		code: "rounds.unknown_round",
	});
});

it("stays fast for a buyer of many entries, whatever SQLite knows about the data", async () => {
	const { db, deps, open, commit, buy, pay } = setup();
	db.exec("BEGIN");
	for (let round = 1; round <= 400; round++) open(round);
	for (let entry = 1; entry <= 4000; entry++) {
		const round = Math.ceil(entry / 10);
		commit(round, entry, `0x${String(entry).padStart(40, "0")}`, 1);
		buy(round, entry, buyer);
		pay("RefundClaimed", entry, buyer, 1_000_000, round);
	}
	db.exec("COMMIT; ANALYZE");
	// Statements prepared after ANALYZE use its numbers.
	const history = createSqliteHistoryStore(db);
	const start = performance.now();
	const { all } = await history.getStats([market], []);
	const { totals, boughtFrom } = await readAccount({ ...deps, history }, buyer);
	expect(performance.now() - start).toBeLessThan(700);
	expect(all).toMatchObject({ purchases: 4000, compensation: "0" });
	expect(totals.buyer).toMatchObject({
		closedPurchases: 4000,
		refunded: "4000000000",
		result: "0",
		sellers: 4000,
	});
	expect(boughtFrom).toHaveLength(50);
});

it("pays back what the sold copies did not take from a larger deposit", async () => {
	const { deps, open, buy, add, pay } = setup();
	open(1);
	add("ForecastCommitted", 1, 1, seller, {
		seller,
		commitHash: `0x${"7".repeat(64)}`,
		price: "1000000",
		collateral: "2000000",
		maxCopies: "1",
	});
	buy(1, 1, buyer);
	add("MarkedUnrevealed", 1, 1, seller);
	const read = async () => (await readAccount(deps, seller)).deals[0];
	expect(await read()).toMatchObject({ result: "-1600000", paidTx: null });
	pay("PayoutClaimed", 1, seller, 400_000);
	expect(await read()).toMatchObject({ result: "-1600000", paidTx: "0x5" });
});

it("counts again only after 10 seconds, and at once after an error", async () => {
	const { deps, clock, open } = setupTraded();
	const readStats = createStatsReader(deps, clock);
	const rounds = async () => (await readStats()).rounds;
	expect(await rounds()).toBe(1);
	open(2);
	clock.ms = 9_999;
	expect(await rounds()).toBe(1);
	clock.ms = 10_000;
	expect(await rounds()).toBe(2);

	let isBroken = true;
	const history = {
		...deps.history,
		getStats: async (...input: Parameters<typeof deps.history.getStats>) => {
			if (isBroken) throw new Error("locked");
			return deps.history.getStats(...input);
		},
	};
	const readAgain = createStatsReader({ ...deps, history }, clock);
	await expect(readAgain()).rejects.toThrow("locked");
	isBroken = false;
	expect((await readAgain()).rounds).toBe(2);
});

it("answers over HTTP with a cursor, and refuses a wrong address", async () => {
	const { deps, clock } = setupTraded();
	const application = {
		checkRate: () => {},
		listTrades: (...input: [typeof id, Position?]) =>
			listTrades(deps, ...input),
		readAccount: (...input: [`0x${string}`, Position?]) =>
			readAccount(deps, ...input),
		readStats: createStatsReader(deps, clock),
	};
	const request = (query = "") => new Request(`http://localhost/${query}`);
	const params = { chainId: "84532", market: market.market, roundId: "1" };
	const trades = await getTrades(
		application,
		request("?cursor=5-0"),
		Promise.resolve(params),
	);
	expect((await trades.json()).items).toHaveLength(3);
	const account = await getAccount(
		application,
		request(),
		Promise.resolve({ address: `0x${"2".repeat(40)}` }),
	);
	expect((await account.json()).deals).toHaveLength(2);
	const wrong = await getAccount(
		application,
		request(),
		Promise.resolve({ address: "0x12" }),
	);
	expect(wrong.status).toBe(400);
	expect((await (await getStats(application, request())).json()).rounds).toBe(
		1,
	);
});
