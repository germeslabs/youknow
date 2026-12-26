import { findTestWallet, testWalletAddresses } from "@youknow/shared";
import { notFound } from "#/core/errors/app-error";
import type { IClock } from "#/core/ports/clock";
import {
	type AccountTotals,
	type Deal,
	type DealRecord,
	type MarketStats,
	newestFirst,
	type Trade,
} from "../domain/history";
import { type Position, toEntry, toRound } from "../domain/round";
import type { SellerStats } from "../domain/seller-stats";
import type { HistoryStore } from "../ports/history-store";
import {
	completeUpTo,
	createHistoryReader,
	PAGE_SIZE,
	type ReadRoundsDeps,
	servedMarket,
} from "./read-rounds";

type Hex = `0x${string}`;

export type ReadHistoryDeps = ReadRoundsDeps & { history: HistoryStore };

type Paged = { nextCursor: Position | null; asOf: number | null };

/** The sales, purchases and payouts of one round. */
export async function listTrades(
	deps: ReadHistoryDeps,
	id: { chainId: number; market: Hex; roundId: bigint },
	cursor?: Position,
): Promise<{ items: Trade[] } & Paged & { now: number }> {
	const { store, history, loadNow } = deps;
	const market = servedMarket(deps, id);
	const now = Number(await loadNow());
	const asOf = await completeUpTo(store, [market]);
	const round = await store.getRound(id.chainId, id.market, id.roundId);
	if (!round)
		throw notFound(
			"There is no such round. A new one appears about 10 seconds after it was opened",
			"rounds.unknown_round",
		);
	const { page, nextCursor } = cutPage(
		await history.listTrades(round, { after: cursor, limit: PAGE_SIZE + 1 }),
	);
	const items = page.map(({ position: _, ...trade }) => ({
		...trade,
		testWallet: findTestWallet(trade.account) ?? null,
	}));
	return { items, nextCursor, asOf, now };
}

export type Account = {
	address: Hex;
	testWallet: string | null;
	totals: AccountTotals;
	/** One for each kind of rounds in which the account has a history as a seller. */
	sellerStats: SellerStats[];
	/** Entries and purchases, newest first. */
	deals: Deal[];
};

/** What an account sold and bought. An address that never traded has empty lists: every address can start. */
export async function readAccount(
	deps: ReadHistoryDeps,
	address: Hex,
	cursor?: Position,
): Promise<Account & Paged & { now: number | null }> {
	const { markets, store, history, loadNow, hasEnvelope } = deps;
	const now = markets.length === 0 ? null : await loadNow();
	const asOf = await completeUpTo(store, markets);
	const [totals, records] = await Promise.all([
		Promise.all(markets.map((market) => history.getTotals(market, address))),
		Promise.all(
			markets.map((market) =>
				history.listDeals(market, address, {
					after: cursor,
					limit: PAGE_SIZE + 1,
				}),
			),
		),
	]);
	const { page, nextCursor } = cutPage(records.flat().sort(newestFirst));
	// Many deals of a page are in the same round, and reading a round counts all its events.
	const rounds = new Map<string, ReturnType<typeof store.getRound>>();
	const loadRound = ({ chainId, market, roundId }: DealRecord) => {
		const key = `${chainId}/${market}/${roundId}`;
		const round =
			rounds.get(key) ?? store.getRound(chainId, market, BigInt(roundId));
		rounds.set(key, round);
		return round;
	};
	const describe = async (record: DealRecord): Promise<Deal[]> => {
		const { chainId, market, roundId, entryId } = record;
		const round = await loadRound(record);
		const entry = await store.getEntry(chainId, market, BigInt(entryId));
		// After a reorganization between two reads: one lost deal must not hide the whole page.
		if (!round || !entry || now === null) return [];
		const { seller, commitHash } = entry.committed;
		const envelopeReady = await hasEnvelope({
			chainId,
			market,
			roundId: BigInt(roundId),
			seller,
			commitHash,
		});
		const { side, time, txHash, result, paidTx } = record;
		const shown = toRound(round, now);
		return [
			{
				side,
				time,
				txHash,
				result,
				paidTx,
				round: shown,
				entry: toEntry(entry, shown.phase, envelopeReady),
			},
		];
	};
	return {
		address,
		testWallet: findTestWallet(address) ?? null,
		totals: addTotals(totals),
		sellerStats:
			now === null ? [] : await createHistoryReader(deps, now)(address),
		deals: (await Promise.all(page.map(describe))).flat(),
		nextCursor,
		asOf,
		now: now === null ? null : Number(now),
	};
}

/** The worker reads new events every 10 seconds, so counting everything again sooner shows nothing new. */
const STATS_LIFETIME_MS = 10_000;

/** Counts over all events, so the answer is kept for a while: it takes longer the more was traded. */
export function createStatsReader(
	{
		markets,
		store,
		history,
	}: Pick<ReadHistoryDeps, "markets" | "store" | "history">,
	clock: IClock,
): () => Promise<MarketStats & { asOf: number | null }> {
	const load = async () => {
		const asOf = await completeUpTo(store, markets);
		return { ...(await history.getStats(markets, testWalletAddresses)), asOf };
	};
	let known: { until: number; stats: ReturnType<typeof load> } | undefined;
	return () => {
		const now = clock.now().getTime();
		if (!known || now >= known.until) {
			const stats = load();
			known = { until: now + STATS_LIFETIME_MS, stats };
			stats.catch(() => {
				if (known?.stats === stats) known = undefined;
			});
		}
		return known.stats;
	};
}

type Placed = { position: Position };

/** The lists are read with one record more than a page, to know whether there is a next one. */
function cutPage<Record extends Placed>(records: readonly Record[]) {
	const page = records.slice(0, PAGE_SIZE);
	const nextCursor =
		records.length > PAGE_SIZE ? (page.at(-1)?.position ?? null) : null;
	return { page, nextCursor };
}

function addTotals(totals: readonly AccountTotals[]): AccountTotals {
	const { sellers, buyers } = {
		sellers: totals.map(({ seller }) => seller),
		buyers: totals.map(({ buyer }) => buyer),
	};
	const count = (values: number[]) =>
		values.reduce((sum, value) => sum + value, 0);
	const add = (values: string[]) =>
		String(values.reduce((sum, value) => sum + BigInt(value), 0n));
	return {
		seller: {
			entries: count(sellers.map(({ entries }) => entries)),
			copiesSold: count(sellers.map(({ copiesSold }) => copiesSold)),
			closedEntries: count(sellers.map(({ closedEntries }) => closedEntries)),
			result: add(sellers.map(({ result }) => result)),
		},
		buyer: {
			purchases: count(buyers.map(({ purchases }) => purchases)),
			spent: add(buyers.map(({ spent }) => spent)),
			closedPurchases: count(
				buyers.map(({ closedPurchases }) => closedPurchases),
			),
			refunded: add(buyers.map(({ refunded }) => refunded)),
			compensation: add(buyers.map(({ compensation }) => compensation)),
			result: add(buyers.map(({ result }) => result)),
		},
	};
}
