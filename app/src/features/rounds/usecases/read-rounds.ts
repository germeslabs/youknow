import {
	type Deployment,
	findTestWallet,
	type RoundPhase,
} from "@youknow/shared";
import { notFound } from "#/core/errors/app-error";
import {
	type Entry,
	type EntryRecord,
	type Position,
	type Round,
	type RoundKind,
	type RoundRecord,
	roundKinds,
	toEntry,
	toRound,
} from "../domain/round";
import {
	type PastEntry,
	type SellerStats,
	toSellerStats,
} from "../domain/seller-stats";
import type { RoundStore } from "../ports/round-store";

type Hex = `0x${string}`;

export type ReadRoundsDeps = {
	markets: readonly Pick<Deployment, "chainId" | "market">[];
	store: RoundStore;
	/** Time of the latest block: the contract compares with the same time. */
	loadNow: () => Promise<bigint>;
	/** Whether the server can deliver the forecast of an entry. */
	hasEnvelope: (entry: {
		chainId: number;
		market: Hex;
		roundId: bigint;
		seller: Hex;
		commitHash: Hex;
	}) => Promise<boolean>;
};

/** `asOf` is the time in the chain up to which the data is complete. Null when nothing was read yet. */
type AsOf = { asOf: number | null };
/** The block time that the phases were computed with. Null when there is no market to ask about. */
type Now = { now: number | null };
type Paged = { nextCursor: Position | null };

export const PAGE_SIZE = 50;

/** So many stored rounds one request reads at most. A rare filter then gives a short page and a cursor to go on. */
const MAX_READ = 1000;

/** So many past entries of one seller are read at most, in each market. A page can have 50 sellers. */
const MAX_HISTORY = 200;

/** An entry with what a buyer can know about its seller. */
export type EntryWithSeller = Entry & {
	/** Null for a seller without entries that count in rounds of this kind. */
	sellerStats: SellerStats | null;
	/** The name of one of our test wallets, whose forecasts are random. */
	testWallet: string | null;
};

/** A round in these phases has not ended. */
const RUNNING: readonly RoundPhase[] = ["open", "live"];

export async function listRounds(
	{ markets, store, loadNow }: ReadRoundsDeps,
	filter: {
		phases?: readonly RoundPhase[] | undefined;
		symbol?: string | undefined;
		cursor?: Position | undefined;
	},
): Promise<{ items: Round[] } & Paged & AsOf & Now> {
	if (markets.length === 0)
		return { items: [], nextCursor: null, asOf: null, now: null };
	const asOf = await completeUpTo(store, markets);
	const now = await loadNow();
	const endsAfter = filter.phases?.every((phase) => RUNNING.includes(phase))
		? now
		: undefined;
	const times = { asOf, now: Number(now) };
	const items: Round[] = [];
	let after = filter.cursor;
	for (let read = 0; read < MAX_READ; read += PAGE_SIZE) {
		const records = await store.listRounds(
			{ after, limit: PAGE_SIZE },
			endsAfter,
		);
		for (const record of records) {
			const round = toRound(record, now);
			const isWanted =
				isServed(markets, record) &&
				(!filter.phases || filter.phases.includes(round.phase)) &&
				(!filter.symbol ||
					round.assets.some(({ symbol }) => symbol === filter.symbol));
			if (!isWanted) continue;
			// One more than a page exists, so there is a next page.
			if (items.length === PAGE_SIZE)
				return { items, nextCursor: after ?? null, ...times };
			items.push(round);
			after = record.position;
		}
		if (records.length < PAGE_SIZE)
			return { items, nextCursor: null, ...times };
		after = records.at(-1)?.position;
	}
	return { items, nextCursor: after ?? null, ...times };
}

export async function readRound(
	deps: ReadRoundsDeps,
	id: { chainId: number; market: Hex; roundId: bigint },
	cursor?: Position,
): Promise<
	Round & { entries: EntryWithSeller[] } & Paged & AsOf & { now: number }
> {
	const { store, loadNow } = deps;
	const market = servedMarket(deps, id);
	// Before the data: while we wait for the node, the worker can store new events.
	const now = await loadNow();
	const asOf = await completeUpTo(store, [market]);
	const record = await store.getRound(id.chainId, id.market, id.roundId);
	if (!record)
		throw notFound(
			"There is no such round. A new one appears about 10 seconds after it was opened",
			"rounds.unknown_round",
		);
	const round = toRound(record, now);
	const records = await store.listEntries(record, {
		after: cursor,
		limit: PAGE_SIZE + 1,
	});
	const page = records.slice(0, PAGE_SIZE);
	const loadStats = createStatsReader(deps, round.kind, now);
	return {
		...round,
		entries: await Promise.all(
			page.map((entry) => describeEntry(deps, entry, round.phase, loadStats)),
		),
		nextCursor:
			records.length > PAGE_SIZE ? (page.at(-1)?.position ?? null) : null,
		asOf,
		now: Number(now),
	};
}

export async function readEntry(
	deps: ReadRoundsDeps,
	id: { chainId: number; market: Hex; entryId: bigint },
): Promise<EntryWithSeller & AsOf> {
	const { store, loadNow } = deps;
	const market = servedMarket(deps, id);
	const now = await loadNow();
	const asOf = await completeUpTo(store, [market]);
	const entry = await store.getEntry(id.chainId, id.market, id.entryId);
	if (!entry)
		throw notFound(
			"There is no such entry. A new one appears about 10 seconds after it was made",
			"rounds.unknown_entry",
		);
	const record = await store.getRound(
		id.chainId,
		id.market,
		BigInt(entry.roundId),
	);
	if (!record)
		throw new Error(`Entry ${entry.entryId} is stored without its round`);
	const { phase, kind } = toRound(record, now);
	const loadStats = createStatsReader(deps, kind, now);
	return { ...(await describeEntry(deps, entry, phase, loadStats)), asOf };
}

async function describeEntry(
	{ hasEnvelope }: ReadRoundsDeps,
	record: EntryRecord,
	phase: RoundPhase,
	loadStats: (seller: Hex) => Promise<SellerStats | null>,
): Promise<EntryWithSeller> {
	const { chainId, market, roundId, committed } = record;
	const envelopeReady = await hasEnvelope({
		chainId,
		market,
		roundId: BigInt(roundId),
		seller: committed.seller,
		commitHash: committed.commitHash,
	});
	const { seller } = committed;
	return {
		...toEntry(record, phase, envelopeReady),
		sellerStats: await loadStats(seller),
		testWallet: findTestWallet(seller) ?? null,
	};
}

/** Reads the past entries of sellers. Rounds are kept, because many sellers of a page were in the same ones. */
function createPastReader(
	{ markets, store }: ReadRoundsDeps,
	now: bigint,
): (seller: Hex) => Promise<PastEntry[]> {
	const rounds = new Map<string, Promise<Round | undefined>>();
	/** Undefined after a reorganization between two reads: one lost round must not hide the whole page. */
	const loadRound = (record: EntryRecord) => {
		const { chainId, market, roundId } = record;
		const key = `${chainId}/${market}/${roundId}`;
		const known = rounds.get(key);
		if (known) return known;
		const loaded = store
			.getRound(chainId, market, BigInt(roundId))
			.then((round) => round && toRound(round, now));
		rounds.set(key, loaded);
		return loaded;
	};
	const loadMarket = async (market: Market, seller: Hex) => {
		// Before the entries: what is stored in between only makes them newer.
		const asOf = (await completeUpTo(store, [market])) ?? 0;
		const records = await store.listSellerEntries(market, seller, MAX_HISTORY);
		const past = await Promise.all(
			records.map(async (record) => {
				const round = await loadRound(record);
				if (!round) return [];
				const entry = toEntry(record, round.phase, false);
				// The reveal can be in the chain already and not in our data yet. A seller must not get −160% for our delay.
				const isUncertain =
					entry.state === "unrevealed" &&
					!record.isMarkedUnrevealed &&
					asOf < (round.revealDeadline ?? 0);
				if (isUncertain) return [];
				return [{ round, entry, soldToOthers: record.soldToOthers }];
			}),
		);
		return past.flat();
	};
	return async (seller) => {
		const past = await Promise.all(
			markets.map((market) => loadMarket(market, seller)),
		);
		return past.flat();
	};
}

/** Reads the history of a seller once for a whole page. */
function createStatsReader(
	deps: ReadRoundsDeps,
	kind: RoundKind,
	now: bigint,
): (seller: Hex) => Promise<SellerStats | null> {
	const loadPast = createPastReader(deps, now);
	const load = async (seller: Hex) =>
		toSellerStats(kind, await loadPast(seller));
	const sellers = new Map<Hex, Promise<SellerStats | null>>();
	return (seller) => {
		const stats = sellers.get(seller) ?? load(seller);
		sellers.set(seller, stats);
		return stats;
	};
}

/** The history of a seller in every kind of rounds where there is one. */
export function createHistoryReader(
	deps: ReadRoundsDeps,
	now: bigint,
): (seller: Hex) => Promise<SellerStats[]> {
	const loadPast = createPastReader(deps, now);
	return async (seller) => {
		const past = await loadPast(seller);
		return roundKinds.flatMap((kind) => toSellerStats(kind, past) ?? []);
	};
}

type Market = Pick<Deployment, "chainId" | "market">;

export function isServed(
	markets: readonly Market[],
	{ chainId, market }: Pick<RoundRecord, "chainId" | "market">,
): boolean {
	return markets.some(
		(served) => served.chainId === chainId && served.market === market,
	);
}

export function servedMarket(
	{ markets }: Pick<ReadRoundsDeps, "markets">,
	market: Market,
): Market {
	if (isServed(markets, market)) return market;
	throw notFound("We do not serve this market", "rounds.unknown_market");
}

/** Read before the data: what is stored in between only makes the answer newer than it says. */
export async function completeUpTo(
	store: Pick<RoundStore, "getCaughtUpTo">,
	markets: readonly Market[],
): Promise<number | null> {
	const times = await Promise.all(
		markets.map(({ chainId, market }) => store.getCaughtUpTo(chainId, market)),
	);
	return times.length === 0 || times.includes(null)
		? null
		: Math.min(...times.map(Number));
}
