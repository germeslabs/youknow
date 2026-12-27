import { findTestWallet, SCORE_SCALE } from "@youknow/shared";
import type { IClock } from "#/core/ports/clock";
import type { TradeRecord } from "../domain/history";
import {
	type MarketEntry,
	type MarketRound,
	type MarketSnapshot,
	refundOf,
} from "../domain/market";
import {
	type EntryRecord,
	type Position,
	type Round,
	type RoundRecord,
	toEntry,
	toRound,
} from "../domain/round";
import type { HistoryStore } from "../ports/history-store";
import type { Page, RoundStore } from "../ports/round-store";
import {
	completeUpTo,
	isServed,
	PAGE_SIZE,
	type ReadRoundsDeps,
} from "./read-rounds";

export type ReadMarketDeps = Pick<ReadRoundsDeps, "markets" | "hasEnvelope"> & {
	store: Pick<RoundStore, "listRounds" | "listEntries" | "getCaughtUpTo">;
	history: Pick<HistoryStore, "readTrades">;
};

/** More than a day of rounds. The pages say when older ones are left out. */
export const MAX_ROUNDS = 200;
/** Entries and trades of one round are read in parts of this size, until there are no more. */
const PART = 1000;
/** The worker reads new events every 3 seconds. */
const LIFETIME_MS = 5_000;
/**
 * So long after its end a finished round is not counted again. The worker reads the last 5 minutes of the chain again
 * and can replace events there, so a round must be much older than that.
 */
const FINISHED_AFTER_S = 3600;

type Snapshot = Omit<MarketSnapshot, "now">;

/**
 * Everything that the pages of the site show, in one answer. It is counted once for all visitors and kept for a few
 * seconds. With `endsAfter` it has only the rounds that end later: a browser that already has the older ones asks for
 * what can still change.
 */
export function createMarketReader(
	deps: ReadMarketDeps,
	clock: IClock,
): (endsAfter?: number) => Promise<MarketSnapshot> {
	let known: { until: number; snapshot: Promise<Snapshot> } | undefined;
	const finished: Finished = new Map();
	return async (endsAfter = 0) => {
		const time = clock.now().getTime();
		const now = Math.floor(time / 1000);
		if (!known || time >= known.until) {
			const snapshot = readMarket(deps, now, finished);
			const asked = { until: time + LIFETIME_MS, snapshot };
			known = asked;
			snapshot.catch(() => {
				if (known === asked) known = undefined;
			});
		}
		const { rounds, ...rest } = await known.snapshot;
		return {
			...rest,
			now,
			rounds: rounds.filter(({ end }) => end > endsAfter),
		};
	};
}

/** Rounds that do not change any more, by market, id, the number of their events and how they ended. */
type Finished = Map<string, MarketRound>;

/** Every forecast has its score, so every refund is known too. */
const isFinished = (
	{ isVoided, isSettled, end, entries }: MarketRound,
	now: number,
) =>
	end + FINISHED_AFTER_S < now &&
	(isVoided || (isSettled && entries.every(({ score }) => score !== null)));

async function readMarket(
	deps: ReadMarketDeps,
	now: number,
	finished: Finished,
): Promise<Snapshot> {
	const { markets, store } = deps;
	const asOf = await completeUpTo(store, markets);
	const { records, isCut } = await listNewest(deps);
	const rounds: MarketRound[] = [];
	const stillFinished: Finished = new Map();
	for (const record of records) {
		const { chainId, market, roundId, entryCount, purchaseCount } = record;
		const { isVoided, settledTx } = record;
		// Read again after an event that was found late, and after a chain reorganization that changed the end of the round.
		const key = [
			chainId,
			market,
			roundId,
			entryCount,
			purchaseCount,
			isVoided,
			settledTx,
		].join("/");
		const round = finished.get(key) ?? (await describe(deps, record, now));
		if (isFinished(round, now)) stillFinished.set(key, round);
		rounds.push(round);
	}
	// Only what this answer has: older rounds leave the page and the memory together.
	finished.clear();
	for (const [key, round] of stillFinished) finished.set(key, round);
	const accounts = rounds.flatMap(({ entries }) =>
		entries.flatMap(({ seller, purchases }) => [
			seller,
			...purchases.map(({ buyer }) => buyer),
		]),
	);
	const testWallets = Object.fromEntries(
		[...new Set(accounts)].flatMap((account) => {
			const name = findTestWallet(account);
			return name ? [[account, name]] : [];
		}),
	);
	return { asOf, isCut, rounds, testWallets };
}

async function listNewest({ markets, store }: ReadMarketDeps) {
	const records: RoundRecord[] = [];
	for (let after: RoundRecord["position"] | undefined; ; ) {
		const page = await store.listRounds({ after, limit: PAGE_SIZE });
		records.push(...page.filter((record) => isServed(markets, record)));
		if (records.length > MAX_ROUNDS)
			return { records: records.slice(0, MAX_ROUNDS), isCut: true };
		if (page.length < PAGE_SIZE) return { records, isCut: false };
		after = page.at(-1)?.position;
	}
}

/** A part of a list would look like the whole one, and all sums over it would be wrong. */
async function readAll<Item extends { position: Position }>(
	read: (page: Page) => Promise<Item[]>,
): Promise<Item[]> {
	const items: Item[] = [];
	for (let after: Position | undefined; ; ) {
		const part = await read({ after, limit: PART });
		items.push(...part);
		if (part.length < PART) return items;
		after = part.at(-1)?.position;
	}
}

async function describe(
	{ store, history, hasEnvelope }: ReadMarketDeps,
	record: RoundRecord,
	now: number,
): Promise<MarketRound> {
	const { chainId, market, roundId } = record;
	const round = toRound(record, BigInt(now));
	// Of this market only: another one can be behind it. Before the entries, so that a late write costs nobody a penalty.
	const marketAsOf = await completeUpTo(store, [record]);
	// Before the entries: the entry of a stored purchase is then stored too.
	const stored = await readAll(async (page) => {
		const id = { chainId, market, roundId: BigInt(roundId) };
		return (await history.readTrades(id, page))?.trades ?? [];
	});
	const entries = await readAll((page) => store.listEntries(record, page));
	const trades = new Map<string, TradeRecord[]>();
	for (const trade of stored) {
		const known = trades.get(trade.entryId);
		if (known) known.push(trade);
		else trades.set(trade.entryId, [trade]);
	}
	return {
		chainId,
		market,
		roundId,
		kind: round.kind,
		start: round.start,
		end: round.end,
		isSettled: record.settled !== null,
		isVoided: record.isVoided,
		assets: round.assets.map(
			({ feedId, symbol, expo, startPrice, endPrice, up }) => ({
				symbol: symbol ?? feedId.slice(0, 6),
				startPrice: toDollars(startPrice, expo),
				endPrice: toDollars(endPrice, expo),
				up,
			}),
		),
		entries: await Promise.all(
			entries.map(async (entry) =>
				describeEntry(
					entry,
					round,
					marketAsOf,
					trades.get(entry.entryId) ?? [],
					// Only a round before its start still sells.
					round.phase === "open" &&
						(await hasEnvelope({
							chainId,
							market,
							roundId: BigInt(roundId),
							seller: entry.committed.seller,
							commitHash: entry.committed.commitHash,
						})),
				),
			),
		),
	};
}

function describeEntry(
	record: EntryRecord,
	round: Round,
	asOf: number | null,
	trades: readonly TradeRecord[],
	envelopeReady: boolean,
): MarketEntry {
	const { entryId, seller, price, maxCopies, probs, score } = toEntry(
		record,
		round,
		asOf,
		envelopeReady,
	);
	const refunds = new Map(
		trades
			.filter(({ kind }) => kind === "refund")
			.map(({ account, amount }) => [account, Number(amount)]),
	);
	const final =
		round.phase === "voided"
			? Number(price)
			: score === null
				? null
				: Number(refundOf(price, score));
	return {
		entryId,
		seller,
		price: Number(price),
		maxCopies,
		envelopeReady,
		probs,
		score: score === null ? null : Number(score) / Number(SCORE_SCALE),
		purchases: trades
			.filter(({ kind }) => kind === "purchase")
			.map(({ account, time }) => ({
				buyer: account,
				time,
				back: refunds.get(account) ?? final,
			}))
			.reverse(),
	};
}

function toDollars(price: string | null, expo: number | null): number | null {
	return price === null || expo === null ? null : Number(price) * 10 ** expo;
}
