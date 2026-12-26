import { findTestWallet, testWalletAddresses } from "@youknow/shared";
import { notFound } from "#/core/errors/app-error";
import type { IClock } from "#/core/ports/clock";
import {
	type AccountRecord,
	type AccountTotals,
	averageCost,
	type Deal,
	type MarketStats,
	type PurchaseTotals,
	type SellerPurchases,
	type SellerTotals,
	type Trade,
} from "../domain/history";
import { type Position, roundKinds, toEntry, toRound } from "../domain/round";
import {
	type BoughtStats,
	type SellerStats,
	toBoughtStats,
	toKnownEntries,
	toPastEntries,
	toSellerStats,
} from "../domain/seller-stats";
import type { HistoryStore } from "../ports/history-store";
import {
	MAX_HISTORY,
	PAGE_SIZE,
	type ReadRoundsDeps,
	requireServedMarket,
} from "./read-rounds";

type Hex = `0x${string}`;

/** Each answer is one call of the store, so that its parts come from one state of the database. */
export type ReadHistoryDeps = Pick<ReadRoundsDeps, "markets" | "loadNow"> & {
	history: HistoryStore;
};

type Paged = { nextCursor: Position | null; asOf: number | null };

/** The sales, purchases and payouts of one round. */
export async function listTrades(
	deps: ReadHistoryDeps,
	id: { chainId: number; market: Hex; roundId: bigint },
	cursor?: Position,
): Promise<{ items: Trade[] } & Paged & { now: number }> {
	const { history, loadNow } = deps;
	requireServedMarket(deps.markets, id);
	const now = Number(await loadNow());
	const stored = await history.readTrades(id, {
		after: cursor,
		limit: PAGE_SIZE + 1,
	});
	if (!stored)
		throw notFound(
			"There is no such round. A new one appears about 10 seconds after it was opened",
			"rounds.unknown_round",
		);
	const { page, nextCursor } = cutPage(stored.trades);
	const items = page.map(({ position: _, ...trade }) => ({
		...trade,
		testWallet: findTestWallet(trade.account) ?? null,
	}));
	return { items, nextCursor, asOf: stored.asOf, now };
}

export type Account = {
	address: Hex;
	testWallet: string | null;
	totals: AccountTotals;
	/** One for each kind of rounds in which the account has a history as a seller. */
	sellerStats: SellerStats[];
	/** The same for the forecasts that it bought, only by asset. */
	boughtStats: BoughtStats[];
	/** The sellers it bought from most often, at most `PAGE_SIZE`. Their number is in the totals. */
	boughtFrom: SellerPurchases[];
	/** Entries and purchases, newest first. */
	deals: Deal[];
};

/** What an account sold and bought. An address that never traded has empty lists: every address can start. */
export async function readAccount(
	deps: ReadHistoryDeps,
	address: Hex,
	cursor?: Position,
): Promise<Account & Paged & { now: number | null }> {
	const { markets, history, loadNow } = deps;
	const now = markets.length === 0 ? null : await loadNow();
	const { asOf, sold, bought, deals, past, pastPurchases } =
		await history.readAccount(
			markets,
			address,
			{ after: cursor, limit: PAGE_SIZE + 1 },
			MAX_HISTORY,
		);
	const { page, nextCursor } = cutPage(deals);
	const boughtFrom = groupBySeller(bought);
	const describe = (
		{ side, time, txHash, result, paidTx, ...deal }: (typeof deals)[number],
		now: bigint,
	): Deal => {
		const round = toRound(deal.round, now);
		const entry = {
			...toEntry(deal.entry, round.phase, deal.envelopeReady),
			testWallet: findTestWallet(deal.entry.committed.seller) ?? null,
		};
		return { side, time, txHash, result, paidTx, round, entry };
	};
	const pastEntries =
		now === null
			? []
			: past.flatMap(({ record, round, asOf }) =>
					toPastEntries(record, toRound(round, now), asOf ?? 0),
				);
	const purchases =
		now === null
			? []
			: pastPurchases.flatMap(({ record, round, asOf }) =>
					toKnownEntries(record, toRound(round, now), asOf ?? 0),
				);
	return {
		address,
		testWallet: findTestWallet(address) ?? null,
		totals: {
			seller: addSold(sold),
			buyer: { ...addPurchases(bought), sellers: boughtFrom.length },
		},
		sellerStats: roundKinds.flatMap(
			(kind) => toSellerStats(kind, pastEntries) ?? [],
		),
		boughtStats: roundKinds.flatMap(
			(kind) => toBoughtStats(kind, purchases) ?? [],
		),
		boughtFrom: boughtFrom.slice(0, PAGE_SIZE),
		deals: now === null ? [] : page.map((deal) => describe(deal, now)),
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

const count = (values: number[]) =>
	values.reduce((sum, value) => sum + value, 0);
const add = (values: string[]) =>
	String(values.reduce((sum, value) => sum + BigInt(value), 0n));

function addSold(totals: readonly SellerTotals[]): SellerTotals {
	return {
		entries: count(totals.map(({ entries }) => entries)),
		copiesSold: count(totals.map(({ copiesSold }) => copiesSold)),
		closedEntries: count(totals.map(({ closedEntries }) => closedEntries)),
		result: add(totals.map(({ result }) => result)),
	};
}

function addPurchases(totals: readonly PurchaseTotals[]) {
	const sum = {
		purchases: count(totals.map(({ purchases }) => purchases)),
		spent: add(totals.map(({ spent }) => spent)),
		closedPurchases: count(
			totals.map(({ closedPurchases }) => closedPurchases),
		),
		compensatedPurchases: count(
			totals.map(({ compensatedPurchases }) => compensatedPurchases),
		),
		refunded: add(totals.map(({ refunded }) => refunded)),
		compensation: add(totals.map(({ compensation }) => compensation)),
		result: add(totals.map(({ result }) => result)),
	};
	return { ...sum, averageCost: averageCost(sum) };
}

/**
 * One for each seller, over all markets. Those with the most purchases come first. Purchases from an unknown seller are
 * only in the totals: the worker can miss an event, and that must not hide the rest of the history.
 */
function groupBySeller(bought: AccountRecord["bought"]): SellerPurchases[] {
	const bySeller = new Map<Hex, PurchaseTotals[]>();
	for (const { seller, ...totals } of bought)
		if (seller) bySeller.set(seller, [...(bySeller.get(seller) ?? []), totals]);
	return [...bySeller]
		.map(([seller, totals]) => ({
			seller,
			testWallet: findTestWallet(seller) ?? null,
			...addPurchases(totals),
		}))
		.sort(
			(one, other) =>
				other.purchases - one.purchases || (one.seller < other.seller ? -1 : 1),
		);
}
