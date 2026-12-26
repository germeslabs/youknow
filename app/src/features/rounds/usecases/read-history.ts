import { findTestWallet, testWalletAddresses } from "@youknow/shared";
import { notFound } from "#/core/errors/app-error";
import type { IClock } from "#/core/ports/clock";
import type {
	AccountTotals,
	Deal,
	MarketStats,
	Trade,
} from "../domain/history";
import { type Position, roundKinds, toEntry, toRound } from "../domain/round";
import {
	type SellerStats,
	toPastEntries,
	toSellerStats,
} from "../domain/seller-stats";
import type { HistoryStore } from "../ports/history-store";
import {
	completeUpTo,
	MAX_HISTORY,
	PAGE_SIZE,
	type ReadRoundsDeps,
	requireServedMarket,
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
	requireServedMarket(deps.markets, id);
	const now = Number(await loadNow());
	// Trades have no seller history, so only the market of the round matters.
	const asOf = await completeUpTo(store, [id]);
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
	const { markets, history, loadNow, hasEnvelope } = deps;
	const now = markets.length === 0 ? null : await loadNow();
	const { asOf, totals, deals, past } = await history.readAccount(
		markets,
		address,
		{ after: cursor, limit: PAGE_SIZE + 1 },
		MAX_HISTORY,
	);
	const { page, nextCursor } = cutPage(deals);
	const describe = async (
		{ side, time, txHash, result, paidTx, ...deal }: (typeof deals)[number],
		now: bigint,
	): Promise<Deal> => {
		const { chainId, market, committed } = deal.entry;
		const { seller, commitHash } = committed;
		const roundId = BigInt(deal.entry.roundId);
		const round = toRound(deal.round, now);
		const envelopeReady = await hasEnvelope({
			chainId,
			market,
			roundId,
			seller,
			commitHash,
		});
		const entry = {
			...toEntry(deal.entry, round.phase, envelopeReady),
			testWallet: findTestWallet(seller) ?? null,
		};
		return { side, time, txHash, result, paidTx, round, entry };
	};
	const pastEntries =
		now === null
			? []
			: past.flatMap(({ record, round, asOf }) =>
					toPastEntries(record, toRound(round, now), asOf ?? 0),
				);
	return {
		address,
		testWallet: findTestWallet(address) ?? null,
		totals: addTotals(totals),
		sellerStats: roundKinds.flatMap(
			(kind) => toSellerStats(kind, pastEntries) ?? [],
		),
		deals:
			now === null
				? []
				: await Promise.all(page.map((deal) => describe(deal, now))),
		nextCursor,
		asOf,
		now: now === null ? null : Number(now),
	};
}

/** The worker reads new events every 10 seconds, so counting everything again sooner shows nothing new. */
const STATS_LIFETIME_MS = 10_000;

/** Counts over all events, so the answer is kept for a while: it takes longer the more was traded. */
export function createStatsReader(
	{ markets, history }: Pick<ReadHistoryDeps, "markets" | "history">,
	clock: IClock,
): () => Promise<MarketStats> {
	const load = () => history.getStats(markets, testWalletAddresses);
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
