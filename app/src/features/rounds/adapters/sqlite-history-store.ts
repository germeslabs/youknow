import { inSnapshot, type SqliteDatabase } from "@youknow/shared/db";
import {
	type AccountRecord,
	averageCost,
	type DealRecord,
	newestFirst,
	type SellerTotals,
	type TradeRecord,
} from "../domain/history";
import { type EntryRecord, earliest, type RoundRecord } from "../domain/round";
import type { SellerEntryRecord } from "../domain/seller-stats";
import type { HistoryStore } from "../ports/history-store";
import type { Page } from "../ports/round-store";
import { createRecordReader } from "./sqlite-round-store";

type Market = Pick<RoundRecord, "chainId" | "market">;

type Row = Record<string, unknown>;

/** The amounts fit into 64 bits: every one of them was paid in real USDC. */
const field = (name: string, table = "event") =>
	`CAST(json_extract(${table}.data, '$.${name}') AS INTEGER)`;
/** As text: Node refuses integers that a JavaScript number cannot hold. */
const sum = (value: string, filter = "") =>
	`CAST(coalesce(sum(${value}) ${filter}, 0) AS TEXT)`;
/** Another event of the same entry. Without INDEXED BY SQLite reads all events of the account again for every row. */
const sameEntry = (name: string) =>
	`events other INDEXED BY events_by_entry WHERE other.chain_id = event.chain_id
	AND other.market = event.market AND other.entry_id = event.entry_id AND other.name = '${name}'`;
const soldCopies = `(SELECT count(*) FROM ${sameEntry("ForecastBought")})`;
const isMarked = `EXISTS (SELECT 1 FROM ${sameEntry("MarkedUnrevealed")})`;

/**
 * A seller who did not reveal loses 1.6 of the price per sold copy. That is final as soon as the entry is marked: when
 * this takes the whole deposit nothing is left to pay out, so there may never be a payout to wait for.
 */
const entryResult =
	"CASE WHEN paid IS NOT NULL THEN paid - deposit WHEN is_marked THEN -(price * 8 / 5) * sold END";

/** From the purchase and the refund of one buyer of one entry. `paid` is null before the refund. */
const purchaseOfGroup = `max(CASE event.name WHEN 'ForecastBought' THEN ${field("price")} END) AS price,
	max(CASE event.name WHEN 'RefundClaimed' THEN ${field("amount")} END) AS paid`;

const compensated = "count(*) FILTER (WHERE paid > price)";

const mine = "event.chain_id = ?1 AND event.market = ?2 AND event.account = ?3";
/** The pluses keep SQLite from walking through all events in this order: it takes the index by round or by account. */
const page = (block: string, logIndex: string, limit: string) =>
	`AND (+event.block_number, event.log_index) < (${block}, ${logIndex})
	ORDER BY +event.block_number DESC, event.log_index DESC LIMIT ${limit}`;
/** First the page and only then what belongs to its rows: an account can have thousands. */
const pageOfMine = (name: string) =>
	`WITH event AS MATERIALIZED (SELECT event.* FROM events event
		WHERE event.name = '${name}' AND ${mine} ${page("?4", "?5", "?6")})`;
const dealColumns = `event.chain_id, event.market, event.round_id, event.entry_id, event.block_time, event.block_number,
	event.log_index, event.tx_hash, payment.tx_hash AS paid_tx`;

const served =
	"(event.chain_id || '/' || event.market) IN (SELECT value FROM json_each(?1))";
const testWallet = "event.account IN (SELECT value FROM json_each(?2))";
const others = "FILTER (WHERE NOT is_test)";

export function createSqliteHistoryStore(db: SqliteDatabase): HistoryStore {
	const listTrades = db.prepare(
		`SELECT event.*, CAST(json_extract(event.data,
			CASE event.name WHEN 'ForecastCommitted' THEN '$.collateral' WHEN 'ForecastBought' THEN '$.price' ELSE '$.amount' END
		) AS TEXT) AS amount FROM events event
		WHERE event.chain_id = ?1 AND event.market = ?2 AND event.round_id = ?3
		AND event.name IN ('ForecastCommitted', 'ForecastBought', 'RefundClaimed', 'PayoutClaimed')
		${page("?4", "?5", "?6")}`,
	);
	const listPurchases = db.prepare(
		`${pageOfMine("ForecastBought")}
		SELECT ${dealColumns}, 'bought' AS side,
			CAST(${field("amount", "payment")} - ${field("price")} AS TEXT) AS result
		FROM event LEFT JOIN events payment ON payment.rowid =
			(SELECT other.rowid FROM ${sameEntry("RefundClaimed")} AND other.account = event.account)`,
	);
	// Grouped: after a reorganization one purchase can be stored twice. `log_index` is of the row with the highest block.
	// Without the index SQLite can read the whole market because of the grouping.
	const listPurchasedEntries = db.prepare(
		`SELECT event.entry_id FROM events event INDEXED BY events_by_account
		WHERE event.name = 'ForecastBought' AND ${mine}
		GROUP BY event.entry_id ORDER BY max(event.block_number) DESC, event.log_index DESC LIMIT ?4`,
	);
	const listEntries = db.prepare(
		`${pageOfMine("ForecastCommitted")}
		SELECT *, CAST(${entryResult} AS TEXT) AS result FROM (
			SELECT ${dealColumns}, 'sold' AS side, ${field("price")} AS price, ${field("collateral")} AS deposit,
				${field("amount", "payment")} AS paid, ${soldCopies} AS sold, ${isMarked} AS is_marked
			FROM event LEFT JOIN events payment ON payment.rowid = (SELECT other.rowid FROM ${sameEntry("PayoutClaimed")}))`,
	);
	// One pass over the events of the account, grouped by entry: a join of purchases and refunds can take seconds, depending
	// on what SQLite knows about the data. An account buys one copy of an entry at most.
	const purchasesBySeller = db.prepare(
		`WITH bought AS MATERIALIZED (SELECT ${purchaseOfGroup},
				(SELECT other.account FROM ${sameEntry("ForecastCommitted")}) AS seller
			FROM events event INDEXED BY events_by_account
			WHERE event.name IN ('ForecastBought', 'RefundClaimed') AND ${mine}
			GROUP BY event.entry_id HAVING price IS NOT NULL)
		SELECT seller, count(*) AS purchases, count(paid) AS closed, ${compensated} AS compensated,
			${sum("price")} AS spent, ${sum("paid")} AS refunded,
			${sum("max(paid - price, 0)")} AS compensation, ${sum("paid - price")} AS result FROM bought GROUP BY seller`,
	);
	const sellerTotals = db.prepare(
		`WITH made AS MATERIALIZED (SELECT ${field("price")} AS price, ${field("collateral")} AS deposit,
				(SELECT ${field("amount", "other")} FROM ${sameEntry("PayoutClaimed")}) AS paid,
				${soldCopies} AS sold, ${isMarked} AS is_marked
			FROM events event WHERE event.name = 'ForecastCommitted' AND ${mine})
		SELECT count(*) AS entries, coalesce(sum(sold), 0) AS sold, count(${entryResult}) AS closed,
			${sum(entryResult)} AS result FROM made`,
	);
	const countRounds = db.prepare(
		`SELECT count(*) FILTER (WHERE event.name = 'RoundOpened') AS opened,
		count(*) FILTER (WHERE event.name = 'RoundSettled') AS settled
		FROM events event WHERE event.name IN ('RoundOpened', 'RoundSettled') AND ${served}`,
	);
	const countEntries = db.prepare(
		`WITH made AS MATERIALIZED (SELECT event.account, ${testWallet} AS is_test
			FROM events event WHERE event.name = 'ForecastCommitted' AND ${served})
		SELECT count(*) AS entries, count(DISTINCT account) AS sellers,
			count(*) ${others} AS other_entries, count(DISTINCT account) ${others} AS other_sellers FROM made`,
	);
	const countPurchases = db.prepare(
		`WITH tests AS MATERIALIZED (SELECT event.chain_id, event.market, event.entry_id
			FROM events event WHERE event.name = 'ForecastCommitted' AND ${testWallet} AND ${served}),
		bought AS MATERIALIZED (SELECT event.account, ${purchaseOfGroup},
				${testWallet} OR (event.chain_id, event.market, event.entry_id) IN tests AS is_test
			FROM events event WHERE event.name IN ('ForecastBought', 'RefundClaimed') AND ${served}
			GROUP BY event.chain_id, event.market, event.entry_id, event.account HAVING price IS NOT NULL)
		SELECT count(*) AS purchases, count(DISTINCT account) AS buyers, ${sum("price")} AS volume,
			count(paid) AS closed, ${compensated} AS compensated,
			${sum("max(paid - price, 0)")} AS compensation, ${sum("paid - price")} AS result,
			count(*) ${others} AS other_purchases, count(DISTINCT account) ${others} AS other_buyers,
			${sum("price", others)} AS other_volume, count(paid) ${others} AS other_closed,
			count(*) FILTER (WHERE paid > price AND NOT is_test) AS other_compensated,
			${sum("max(paid - price, 0)", others)} AS other_compensation, ${sum("paid - price", others)} AS other_result
		FROM bought`,
	);
	// The same rule as `hasForEntry` of the envelopes slice, see "An envelope belongs to an entry" in docs/specs/backend.md.
	// It is repeated here to read it in the same snapshot. Only whether the envelope is there: its forecast is secret.
	const findEnvelope = db.prepare(
		`SELECT 1 FROM envelopes WHERE chain_id = ? AND market = ? AND commit_hash = ? AND round_id = ? AND seller = ?`,
	);
	const reader = createRecordReader(db);
	const hasEnvelope = ({ chainId, market, roundId, committed }: EntryRecord) =>
		findEnvelope.get(
			chainId,
			market,
			committed.commitHash,
			roundId,
			committed.seller,
		) !== undefined;
	const loadAsOf = (markets: readonly Market[]) =>
		earliest(
			markets.map(({ chainId, market }) =>
				reader.getCaughtUpTo(chainId, market),
			),
		);
	const listDeals = (
		{ chainId, market }: Market,
		account: string,
		page: Page,
	): DealRecord[] => {
		const input = [chainId, market, account, ...pageOf(page)] as const;
		return [...listPurchases.all(...input), ...listEntries.all(...input)].map(
			(row) => toDeal(row),
		);
	};
	const getSold = (
		{ chainId, market }: Market,
		account: string,
	): SellerTotals => {
		const row = sellerTotals.get(chainId, market, account) as Row;
		return {
			entries: Number(row.entries),
			copiesSold: Number(row.sold),
			closedEntries: Number(row.closed),
			result: String(row.result),
		};
	};
	const listBought = (
		{ chainId, market }: Market,
		account: string,
	): AccountRecord["bought"] =>
		purchasesBySeller.all(chainId, market, account).map((row) => ({
			seller: row.seller as `0x${string}` | null,
			purchases: Number(row.purchases),
			spent: String(row.spent),
			closedPurchases: Number(row.closed),
			compensatedPurchases: Number(row.compensated),
			refunded: String(row.refunded),
			compensation: String(row.compensation),
			result: String(row.result),
		}));
	return {
		readTrades: async ({ chainId, market, roundId }, page) =>
			inSnapshot(db, () => {
				if (!reader.getRound(chainId, market, String(roundId)))
					return undefined;
				return {
					asOf: reader.getCaughtUpTo(chainId, market),
					trades: listTrades
						.all(chainId, market, String(roundId), ...pageOf(page))
						.map((row) => toTrade(row)),
				};
			}),
		readAccount: async (markets, account, page, maxHistory) =>
			inSnapshot(db, () => {
				// Many deals and entries are in the same round, and reading a round counts all its events.
				const rounds = new Map<string, RoundRecord>();
				const findRound = (at: DealRecord | EntryRecord) => {
					const { chainId, market, roundId } = at;
					const key = `${chainId}/${market}/${roundId}`;
					const round =
						rounds.get(key) ?? reader.getRound(chainId, market, roundId);
					if (round) rounds.set(key, round);
					return round;
				};
				const loadRound = (at: DealRecord | SellerEntryRecord) => {
					const round = findRound(at);
					if (!round)
						throw new Error(`Entry ${at.entryId} is stored without its round`);
					return round;
				};
				const deals = markets
					.flatMap((market) => listDeals(market, account, page))
					.sort(newestFirst)
					.slice(0, page.limit)
					.map((deal) => {
						const { chainId, market, entryId } = deal;
						const round = loadRound(deal);
						const entry = reader.getEntry(chainId, market, entryId);
						if (!entry)
							throw new Error(`A deal is stored without its entry ${entryId}`);
						return {
							...deal,
							round,
							entry,
							envelopeReady: hasEnvelope(entry),
							asOf: reader.getCaughtUpTo(chainId, market),
						};
					});
				const past = markets.flatMap((market) => {
					const asOf = reader.getCaughtUpTo(market.chainId, market.market);
					return reader
						.listSellerEntries(market, account, maxHistory)
						.map((record) => ({ record, round: loadRound(record), asOf }));
				});
				// The worker can miss an event, and that must not hide the rest of the history.
				const pastPurchases = markets.flatMap(({ chainId, market }) => {
					const asOf = reader.getCaughtUpTo(chainId, market);
					return listPurchasedEntries
						.all(chainId, market, account, maxHistory)
						.flatMap(({ entry_id }) => {
							const record = reader.getEntry(
								chainId,
								market,
								entry_id as string,
							);
							const round = record && findRound(record);
							return round ? [{ record, round, asOf }] : [];
						});
				});
				return {
					asOf: loadAsOf(markets),
					sold: markets.map((market) => getSold(market, account)),
					bought: markets.flatMap((market) => listBought(market, account)),
					deals,
					past,
					pastPurchases,
				};
			}),
		getStats: async (markets, testWallets) => {
			const servedMarkets = JSON.stringify(
				markets.map(({ chainId, market }) => `${chainId}/${market}`),
			);
			const tests = JSON.stringify(testWallets);
			const { asOf, rounds, made, bought } = inSnapshot(db, () => ({
				asOf: loadAsOf(markets),
				rounds: countRounds.get(servedMarkets) as Row,
				made: countEntries.get(servedMarkets, tests) as Row,
				bought: countPurchases.get(servedMarkets, tests) as Row,
			}));
			const activity = (prefix: "" | "other_") => {
				const closedPurchases = Number(bought[`${prefix}closed`]);
				const result = String(bought[`${prefix}result`]);
				return {
					entries: Number(made[`${prefix}entries`]),
					sellers: Number(made[`${prefix}sellers`]),
					purchases: Number(bought[`${prefix}purchases`]),
					buyers: Number(bought[`${prefix}buyers`]),
					volume: String(bought[`${prefix}volume`]),
					closedPurchases,
					compensatedPurchases: Number(bought[`${prefix}compensated`]),
					averageCost: averageCost({ closedPurchases, result }),
					compensation: String(bought[`${prefix}compensation`]),
				};
			};
			return {
				asOf,
				rounds: Number(rounds.opened),
				settledRounds: Number(rounds.settled),
				all: activity(""),
				withoutTestWallets: activity("other_"),
			};
		},
	};
}

function pageOf({ after, limit }: Page): [number, number, number] {
	return [after?.block ?? Number.MAX_SAFE_INTEGER, after?.logIndex ?? 0, limit];
}

const kinds: Record<string, TradeRecord["kind"]> = {
	ForecastCommitted: "sale",
	ForecastBought: "purchase",
	RefundClaimed: "refund",
	PayoutClaimed: "payout",
};

function placeOf(row: Row) {
	return {
		entryId: row.entry_id as string,
		time: Number(row.block_time),
		txHash: row.tx_hash as `0x${string}`,
		position: {
			block: Number(row.block_number),
			logIndex: Number(row.log_index),
		},
	};
}

function toTrade(row: Row): TradeRecord {
	return {
		kind: kinds[String(row.name)] as TradeRecord["kind"],
		account: row.account as `0x${string}`,
		amount: String(row.amount),
		...placeOf(row),
	};
}

function toDeal(row: Row): DealRecord {
	return {
		side: row.side as DealRecord["side"],
		chainId: row.chain_id as number,
		market: row.market as `0x${string}`,
		roundId: row.round_id as string,
		...placeOf(row),
		result: row.result as string | null,
		paidTx: row.paid_tx as `0x${string}` | null,
	};
}
