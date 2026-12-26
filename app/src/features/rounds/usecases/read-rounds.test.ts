import { feeds, type RoundPhase } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import { createSqliteRoundStore } from "../adapters/sqlite-round-store";
import { getEntry, getRound, getRounds } from "../api/get-rounds";
import type { Position } from "../domain/round";
import { listRounds, readEntry, readRound } from "./read-rounds";

const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const market = { chainId: 84532, market: address("a") };
const seller = address("1");
const commitHash = `0x${"7".repeat(64)}`;
const [eth, sol] = feeds.map(({ id }) => id);
const id = { ...market, roundId: 1n };

function setup(now = 50n) {
	const db = openDatabase();
	const insert = db.prepare(
		"INSERT INTO events VALUES (84532, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?)",
	);
	let block = 0;
	/** Stored like the worker does it: integers are decimal strings. */
	const add = (
		name: string,
		roundId: number,
		entryId: number | null,
		data: object = {},
		from: string = market.market,
		account: string | null = null,
	) => {
		block++;
		insert.run(
			from,
			block,
			`0x${block}`,
			name,
			String(roundId),
			entryId === null ? null : String(entryId),
			account,
			JSON.stringify(data),
		);
	};
	const chain = { now };
	const deps = {
		markets: [market],
		store: createSqliteRoundStore(db),
		loadNow: async () => chain.now,
		hasEnvelope: async (entry: { seller: string }) => entry.seller === seller,
	};
	return {
		chain,
		deps,
		add,
		open: (roundId: number, change: object = {}, from?: string) =>
			add(
				"RoundOpened",
				roundId,
				null,
				{
					start: "100",
					end: "200",
					assets: [eth, sol],
					benchmark: `0x${"0".repeat(64)}`,
					revealWindow: "50",
					voidDelay: "300",
					...change,
				},
				from,
			),
		commit: (entryId: number, by: string = seller) =>
			add("ForecastCommitted", 1, entryId, {
				seller: by,
				commitHash,
				price: "1000000",
				collateral: "4800000",
				maxCopies: "3",
			}),
		settle: () =>
			add("RoundSettled", 1, null, {
				outcomes: "2",
				settledAt: "210",
				revealDeadline: "260",
				startPrices: ["300000000000", "15000000000"],
				endPrices: ["290000000000", "16000000000"],
			}),
		caughtUpTo: (time: number, from: string = market.market) =>
			db
				.prepare("INSERT OR REPLACE INTO cursors VALUES (84532, ?, 1, ?)")
				.run(from, time),
	};
}

it("shows an open round with its entries", async () => {
	const { deps, open, commit, add, caughtUpTo } = setup();
	open(1);
	commit(1);
	commit(2, address("2"));
	add("ForecastBought", 1, 1);
	add("ForecastBought", 1, 1);
	caughtUpTo(49);
	const round = await readRound(deps, id);
	expect(round).toMatchObject({
		roundId: "1",
		kind: "demo",
		phase: "open",
		start: 100,
		end: 200,
		revealDeadline: null,
		voidAfter: 500,
		entryCount: 2,
		purchaseCount: 2,
		openedTx: "0x1",
		settledTx: null,
		nextCursor: null,
		asOf: 49,
	});
	expect(round.assets).toEqual([
		{
			feedId: eth,
			symbol: "ETH",
			expo: -8,
			startPrice: null,
			endPrice: null,
			up: null,
		},
		{
			feedId: sol,
			symbol: "SOL",
			expo: -8,
			startPrice: null,
			endPrice: null,
			up: null,
		},
	]);
	expect(round.entries).toMatchObject([
		{ entryId: "2", sold: 0, envelopeReady: false, state: "sealed" },
		{
			entryId: "1",
			seller,
			commitHash,
			price: "1000000",
			collateral: "4800000",
			sold: 2,
			maxCopies: 3,
			envelopeReady: true,
			state: "sealed",
			probs: null,
			score: null,
		},
	]);
});

it("shows prices, sides and the revealed forecast as it was scored", async () => {
	const { deps, open, commit, settle, add } = setup(220n);
	open(1);
	commit(1);
	commit(2);
	settle();
	add("ForecastRevealed", 1, 1, { probs: ["9500", "4500"], score: "-123" });
	const round = await readRound(deps, id);
	expect(round).toMatchObject({ phase: "reveal", revealDeadline: 260 });
	expect(round.assets).toMatchObject([
		{ startPrice: "300000000000", endPrice: "290000000000", up: false },
		{ startPrice: "15000000000", endPrice: "16000000000", up: true },
	]);
	expect(round.entries).toMatchObject([
		{ entryId: "2", state: "sealed", probs: null, score: null },
		{ entryId: "1", state: "revealed", probs: [8000, 4500], score: "-123" },
	]);
});

it("counts a hidden forecast as unrevealed from the deadline, before anybody marks it", async () => {
	const { deps, open, commit, settle, chain, caughtUpTo } = setup(259n);
	open(1);
	commit(1);
	settle();
	const entry = { ...market, entryId: 1n };
	expect(await readEntry(deps, entry)).toMatchObject({ state: "sealed" });
	chain.now = 260n;
	// Our data ends before the deadline: the reveal can be in the chain already.
	caughtUpTo(259);
	expect(await readEntry(deps, entry)).toMatchObject({
		state: "sealed",
		score: null,
	});
	caughtUpTo(260);
	expect(await readEntry(deps, entry)).toMatchObject({
		state: "unrevealed",
		score: "-16000000000",
	});
});

it.each<[bigint, RoundPhase]>([
	[99n, "open"],
	[100n, "live"],
	[200n, "awaiting"],
])("at %s seconds the round is %s", async (now, phase) => {
	const { deps, open, add } = setup(now);
	open(1);
	expect((await listRounds(deps, {})).items[0]?.phase).toBe(phase);
	add("RoundVoided", 1, null);
	expect((await listRounds(deps, {})).items[0]?.phase).toBe("voided");
});

it("finds rounds by phase and asset, and leaves out markets we do not serve", async () => {
	const { deps, open } = setup();
	open(1);
	open(2, { start: "10", assets: [eth] });
	open(3, {}, address("d"));
	const found = async (filter: Parameters<typeof listRounds>[1]) =>
		(await listRounds(deps, filter)).items.map(({ roundId }) => roundId);
	expect(await found({})).toEqual(["2", "1"]);
	expect(await found({ phases: ["live"] })).toEqual(["2"]);
	expect(await found({ phases: ["live", "open"] })).toEqual(["2", "1"]);
	expect(await found({ symbol: "SOL" })).toEqual(["1"]);
	expect(await found({ symbol: "BTC" })).toEqual([]);
	expect(await found({ phases: ["closed"] })).toEqual([]);
});

it("goes through all pages without losing or repeating a round", async () => {
	const { deps, open } = setup();
	// Every third one is not in the wanted phase.
	for (let round = 1; round <= 180; round++)
		open(round, round % 3 === 0 ? { start: "10" } : {});
	const seen: string[] = [];
	const sizes: number[] = [];
	let cursor: Position | undefined;
	do {
		const page = await listRounds(deps, { phases: ["open"], cursor });
		seen.push(...page.items.map(({ roundId }) => roundId));
		sizes.push(page.items.length);
		cursor = page.nextCursor ?? undefined;
	} while (cursor);
	expect(sizes).toEqual([50, 50, 20]);
	expect(new Set(seen).size).toBe(120);
	expect(seen[0]).toBe("179");
	expect(seen.at(-1)).toBe("1");
});

it("does not read past rounds to find running ones", async () => {
	const { deps, open } = setup();
	open(1, { end: "1000" });
	for (let round = 2; round <= 300; round++) open(round, { end: "50" });
	let read = 0;
	const store = {
		...deps.store,
		listRounds: async (...args: Parameters<typeof deps.store.listRounds>) => {
			const records = await deps.store.listRounds(...args);
			read += records.length;
			return records;
		},
	};
	const page = await listRounds({ ...deps, store }, { phases: ["open"] });
	expect(page.items.map(({ roundId }) => roundId)).toEqual(["1"]);
	expect(read).toBe(1);

	const none = await listRounds(
		{ ...deps, store, loadNow: async () => 1000n },
		{ phases: ["open", "live"] },
	);
	expect(none).toMatchObject({ items: [], nextCursor: null });
	expect(read).toBe(1);
});

it("reads a limited number of rounds for a rare filter, and goes on from the cursor", async () => {
	const { deps, open, add } = setup();
	open(1);
	add("RoundVoided", 1, null);
	for (let round = 2; round <= 1002; round++) open(round);
	const filter = { phases: ["voided"] as const };
	const first = await listRounds(deps, filter);
	expect(first.items).toEqual([]);
	const cursor = first.nextCursor ?? undefined;
	expect(cursor).toBeDefined();
	const second = await listRounds(deps, { ...filter, cursor });
	expect(second.items.map(({ roundId }) => roundId)).toEqual(["1"]);
	expect(second.nextCursor).toBeNull();
});

it("gives the entries of a round in pages", async () => {
	const { deps, open, commit } = setup();
	open(1);
	for (let entry = 1; entry <= 51; entry++) commit(entry);
	const first = await readRound(deps, id);
	expect(first.entries).toHaveLength(50);
	const second = await readRound(deps, id, first.nextCursor ?? undefined);
	expect(second.entries.map(({ entryId }) => entryId)).toEqual(["1"]);
	expect(second.nextCursor).toBeNull();
});

it("shows one state of the database when an event is stored while it waits for the node", async () => {
	const { deps, open, commit } = setup();
	open(1);
	const round = await readRound(
		{
			...deps,
			loadNow: async () => {
				commit(1);
				return 50n;
			},
		},
		id,
	);
	expect(round.entryCount).toBe(1);
	expect(round.entries).toHaveLength(1);
});

it("refuses what does not exist", async () => {
	const { deps } = setup();
	const other = { ...id, market: address("d") };
	await expect(readRound(deps, id)).rejects.toMatchObject({
		code: "rounds.unknown_round",
	});
	await expect(readRound(deps, other)).rejects.toMatchObject({
		code: "rounds.unknown_market",
	});
	await expect(
		readEntry(deps, { ...market, entryId: 1n }),
	).rejects.toMatchObject({ code: "rounds.unknown_entry" });
	expect(await listRounds({ ...deps, markets: [] }, {})).toEqual({
		items: [],
		nextCursor: null,
		asOf: null,
		now: null,
	});
});

it("answers over HTTP", async () => {
	const { deps, open, commit } = setup();
	for (let round = 1; round <= 51; round++) open(round);
	commit(1);
	const application = {
		checkRate: () => {},
		listRounds: (filter: Parameters<typeof listRounds>[1]) =>
			listRounds(deps, filter),
		readRound: (round: typeof id, cursor?: Position) =>
			readRound(deps, round, cursor),
		readEntry: (entry: Parameters<typeof readEntry>[1]) =>
			readEntry(deps, entry),
	};
	const list = async (query: string) => {
		const request = new Request(`http://localhost/api/rounds${query}`);
		const response = await getRounds(application, request);
		return { status: response.status, body: await response.json() };
	};
	const first = await list("?phase=open,live&asset=ETH");
	expect(first.status).toBe(200);
	expect(first.body.items).toHaveLength(50);
	expect(first.body.nextCursor).toBe("2-0");
	const second = await list("?cursor=2-0");
	expect(second.body).toMatchObject({
		items: [{ roundId: "1" }],
		nextCursor: null,
	});
	for (const wrong of ["?phase=opened", "?asset=DOGE", "?cursor=x"])
		expect((await list(wrong)).status).toBe(400);

	const params = { chainId: "84532", market: market.market };
	const request = new Request("http://localhost/api");
	const round = await getRound(
		application,
		request,
		Promise.resolve({ ...params, roundId: "1" }),
	);
	expect((await round.json()).entries).toHaveLength(1);
	const entry = await getEntry(
		application,
		request,
		Promise.resolve({ ...params, entryId: "9" }),
	);
	expect(entry.status).toBe(404);
});

/** Rounds 1 to `count` of the seller, each with one entry of the same number. */
function setupHistory(count: number) {
	const base = setup(1_000n);
	const { add, open } = base;
	const settled = {
		outcomes: "2",
		settledAt: "210",
		revealDeadline: "260",
		startPrices: ["1", "1"],
		endPrices: ["1", "2"],
	};
	const commit = (round: number, by: string, from?: string) =>
		add(
			"ForecastCommitted",
			round,
			round,
			{ seller: by, commitHash, price: "5", collateral: "8", maxCopies: "1" },
			from,
			by,
		);
	for (let round = 1; round <= count; round++) {
		open(round);
		commit(round, seller);
		add("RoundSettled", round, null, settled);
		add("ForecastRevealed", round, round, {
			probs: ["9500", "7000"],
			score: "-100",
		});
	}
	return { ...base, settled, commit };
}

it("shows the history of a seller next to an entry", async () => {
	const { deps, add } = setupHistory(3);
	add("ForecastBought", 1, 1, {}, undefined, seller);
	add("ForecastBought", 2, 2, {}, undefined, seller);
	add("ForecastBought", 2, 2, {}, undefined, address("2"));
	const { entries } = await readRound(deps, id);
	expect(entries[0]).toMatchObject({
		testWallet: null,
		sellerStats: {
			kind: "demo",
			rounds: 3,
			soldRounds: 1,
			calls: 6,
			accuracy: 5000,
			confidence: 7500,
			avgScore: "-100",
		},
	});
	const entry = await readEntry(deps, { ...market, entryId: 1n });
	expect(entry.sellerStats).toEqual(entries[0]?.sellerStats);
});

it("counts a hidden forecast against its seller from the deadline", async () => {
	const { deps, open, commit, add, settled, chain, caughtUpTo } =
		setupHistory(1);
	open(2);
	commit(2, seller);
	add("RoundSettled", 2, null, settled);
	const rounds = async (now: bigint) => {
		chain.now = now;
		return (await readRound(deps, id)).entries[0]?.sellerStats?.rounds;
	};
	caughtUpTo(260);
	expect(await rounds(259n)).toBe(1);
	expect(await rounds(260n)).toBe(2);
	// Our data ends before the deadline: the reveal can be in the chain already.
	caughtUpTo(259);
	expect(await rounds(500n)).toBe(1);
	add("MarkedUnrevealed", 2, 2);
	expect(await rounds(500n)).toBe(2);
});

it("counts all markets we serve and no other", async () => {
	const { deps, open, commit, add, settled } = setupHistory(1);
	const other = address("d");
	open(1, {}, other);
	commit(1, seller, other);
	add("RoundSettled", 1, null, settled, other);
	add("MarkedUnrevealed", 1, 1, {}, other);
	const rounds = async (markets: (typeof market)[]) =>
		(await readRound({ ...deps, markets }, id)).entries[0]?.sellerStats?.rounds;
	expect(await rounds([market])).toBe(1);
	expect(await rounds([market, { ...market, market: other }])).toBe(2);
});

it("reports the oldest market cursor but checks each reveal against its own market", async () => {
	const { deps, open, commit, add, settled, caughtUpTo } = setupHistory(0);
	const other = address("d");
	const markets = [market, { ...market, market: other }];
	for (const { market: from } of markets) {
		open(1, {}, from);
		commit(1, seller, from);
		add("RoundSettled", 1, null, settled, from);
	}
	caughtUpTo(1000);
	const check = async (asOf: number | null, unrevealedRounds: number) => {
		const page = await readRound({ ...deps, markets }, id);
		const entry = await readEntry(
			{ ...deps, markets },
			{ ...market, entryId: 1n },
		);
		expect([page.asOf, entry.asOf]).toEqual([asOf, asOf]);
		expect(entry.sellerStats?.unrevealedRounds).toBe(unrevealedRounds);
		expect(page.entries[0]?.sellerStats).toEqual(entry.sellerStats);
		// This market is complete, whatever the other one is.
		expect([page.entries[0]?.state, entry.state]).toEqual([
			"unrevealed",
			"unrevealed",
		]);
	};
	await check(null, 1);
	caughtUpTo(259, other);
	await check(259, 1);
	caughtUpTo(260, other);
	await check(260, 2);
});

it("reads the history of a seller once for a page, and names our test wallets", async () => {
	const { deps, commit, open } = setupHistory(1);
	open(9);
	const ours = "0x7430adafcaf53b3a4d988e4f009fc4830d0e36a8";
	commit(9, ours);
	commit(9, seller);
	commit(9, seller);
	const asked: string[] = [];
	const store: typeof deps.store = {
		...deps.store,
		listSellerEntries: (from, who, limit) => {
			asked.push(who);
			return deps.store.listSellerEntries(from, who, limit);
		},
	};
	const { entries } = await readRound(
		{ ...deps, store },
		{ ...id, roundId: 9n },
	);
	expect(asked.sort()).toEqual([seller, ours].sort());
	expect(entries.map(({ testWallet }) => testWallet)).toEqual([
		null,
		null,
		"youknow test seller",
	]);
	expect(entries[2]?.sellerStats).toBeNull();
});

it("leaves out an entry whose round is gone, and still shows the page", async () => {
	const { deps, commit } = setupHistory(1);
	commit(77, seller);
	const { entries } = await readRound(deps, id);
	expect(entries[0]?.sellerStats?.rounds).toBe(1);
});

it("shows only the newest 200 rounds of a seller", async () => {
	const { deps, add } = setupHistory(201);
	// Only the oldest round and the newest one were sold.
	add("ForecastBought", 1, 1, {}, undefined, address("2"));
	add("ForecastBought", 201, 201, {}, undefined, address("2"));
	const { entries } = await readRound(deps, id);
	expect(entries[0]?.sellerStats).toMatchObject({ rounds: 200, soldRounds: 1 });
});
