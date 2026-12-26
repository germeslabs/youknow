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
		"INSERT INTO events VALUES (84532, ?, ?, 0, ?, 0, ?, ?, ?, NULL, ?)",
	);
	let block = 0;
	/** Stored like the worker does it: integers are decimal strings. */
	const add = (
		name: string,
		roundId: number,
		entryId: number | null,
		data: object = {},
		from: string = market.market,
	) => {
		block++;
		insert.run(
			from,
			block,
			`0x${block}`,
			name,
			String(roundId),
			entryId === null ? null : String(entryId),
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
		caughtUpTo: (time: number) =>
			db
				.prepare("INSERT OR REPLACE INTO cursors VALUES (84532, ?, 1, ?)")
				.run(market.market, time),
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
	const { deps, open, commit, settle, chain } = setup(259n);
	open(1);
	commit(1);
	settle();
	const entry = { ...market, entryId: 1n };
	expect(await readEntry(deps, entry)).toMatchObject({ state: "sealed" });
	chain.now = 260n;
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
	for (const wrong of ["?phase=opened", "?asset=BTC", "?cursor=x"])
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
