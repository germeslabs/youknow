import type { SqliteDatabase } from "@youknow/shared/db";
import type { EntryRecord, Position, RoundRecord } from "../domain/round";
import type { Page, RoundStore } from "../ports/round-store";

const sameRound =
	"other.chain_id = event.chain_id AND other.market = event.market AND other.round_id = event.round_id";
const sameEntry =
	"other.chain_id = event.chain_id AND other.market = event.market AND other.entry_id = event.entry_id";

const roundColumns = `event.*,
	(SELECT data FROM events other WHERE ${sameRound} AND name = 'RoundSettled') AS settled,
	(SELECT tx_hash FROM events other WHERE ${sameRound} AND name = 'RoundSettled') AS settled_tx,
	EXISTS (SELECT 1 FROM events other WHERE ${sameRound} AND name = 'RoundVoided') AS is_voided,
	(SELECT count(*) FROM events other WHERE ${sameRound} AND name = 'ForecastCommitted') AS entry_count,
	(SELECT count(*) FROM events other WHERE ${sameRound} AND name = 'ForecastBought') AS purchase_count`;
const selectRounds = `SELECT ${roundColumns} FROM events event WHERE event.name = 'RoundOpened'`;
// Without INDEXED BY SQLite prefers the index with the right order and reads all past rounds.
const selectRoundsByEnd = `SELECT ${roundColumns} FROM events event INDEXED BY rounds_by_end
	WHERE event.name = 'RoundOpened' AND CAST(json_extract(event.data, '$.end') AS INTEGER) > ?`;
const selectEntries = `SELECT event.*,
	(SELECT count(*) FROM events other WHERE ${sameEntry} AND name = 'ForecastBought') AS sold,
	(SELECT data FROM events other WHERE ${sameEntry} AND name = 'ForecastRevealed') AS revealed,
	EXISTS (SELECT 1 FROM events other WHERE ${sameEntry} AND name = 'MarkedUnrevealed') AS is_marked
	FROM events event WHERE event.name = 'ForecastCommitted'`;
const selectSellerEntries = selectEntries.replace(
	"SELECT event.*,",
	`SELECT event.*,
	(SELECT count(*) FROM events other WHERE ${sameEntry} AND name = 'ForecastBought'
		AND other.account <> event.account) AS sold_to_others,`,
);
const page = `AND (event.block_number, event.log_index) < (?, ?)
	ORDER BY event.block_number DESC, event.log_index DESC LIMIT ?`;

type Hex = `0x${string}`;

/** Single records, read at once: the history store needs several of them from one snapshot of the database. */
export function createRecordReader(db: SqliteDatabase) {
	const getRound = db.prepare(
		`${selectRounds} AND event.chain_id = ? AND event.market = ? AND event.round_id = ?`,
	);
	const getEntry = db.prepare(
		`${selectEntries} AND event.chain_id = ? AND event.market = ? AND event.entry_id = ?`,
	);
	// The plus keeps SQLite from walking through all events of the market in this order: it takes the index by account.
	const listSellerEntries = db.prepare(
		`${selectSellerEntries} AND event.chain_id = ? AND event.market = ? AND event.account = ?
		ORDER BY +event.block_number DESC, event.log_index DESC LIMIT ?`,
	);
	const getCursor = db.prepare(
		"SELECT caught_up_to FROM cursors WHERE chain_id = ? AND market = ?",
	);
	return {
		getRound: (chainId: number, market: Hex, roundId: string) => {
			const row = getRound.get(chainId, market, roundId);
			return row && toRoundRecord(row);
		},
		getEntry: (chainId: number, market: Hex, entryId: string) => {
			const row = getEntry.get(chainId, market, entryId);
			return row && toEntryRecord(row);
		},
		listSellerEntries: (
			{ chainId, market }: { chainId: number; market: Hex },
			seller: Hex,
			limit: number,
		) =>
			listSellerEntries.all(chainId, market, seller, limit).map((row) => ({
				...toEntryRecord(row),
				soldToOthers: Number(row.sold_to_others),
			})),
		getCaughtUpTo: (chainId: number, market: Hex) =>
			(getCursor.get(chainId, market)?.caught_up_to ?? null) as number | null,
	};
}

export function createSqliteRoundStore(db: SqliteDatabase): RoundStore {
	const reader = createRecordReader(db);
	const listRounds = db.prepare(`${selectRounds} ${page}`);
	const listRoundsByEnd = db.prepare(`${selectRoundsByEnd} ${page}`);
	const listEntries = db.prepare(
		`${selectEntries} AND event.chain_id = ? AND event.market = ? AND event.round_id = ? ${page}`,
	);
	return {
		listRounds: async (page, endsAfter) =>
			(endsAfter === undefined
				? listRounds.all(...pageOf(page))
				: listRoundsByEnd.all(endsAfter, ...pageOf(page))
			).map((row) => toRoundRecord(row)),
		getRound: async (chainId, market, roundId) =>
			reader.getRound(chainId, market, String(roundId)),
		listEntries: async ({ chainId, market, roundId }, page) =>
			listEntries
				.all(chainId, market, roundId, ...pageOf(page))
				.map((row) => toEntryRecord(row)),
		listSellerEntries: async (market, seller, limit) =>
			reader.listSellerEntries(market, seller, limit),
		getEntry: async (chainId, market, entryId) =>
			reader.getEntry(chainId, market, String(entryId)),
		getCaughtUpTo: async (chainId, market) =>
			reader.getCaughtUpTo(chainId, market),
	};
}

function pageOf({ after, limit }: Page): [number, number, number] {
	return [after?.block ?? Number.MAX_SAFE_INTEGER, after?.logIndex ?? 0, limit];
}

type Row = Record<string, unknown>;

function commonOf(row: Row) {
	return {
		chainId: row.chain_id as number,
		market: row.market as `0x${string}`,
		roundId: row.round_id as string,
		position: {
			block: row.block_number,
			logIndex: row.log_index,
		} as Position,
	};
}

function toRoundRecord(row: Row): RoundRecord {
	return {
		...commonOf(row),
		opened: JSON.parse(String(row.data)),
		openedTx: row.tx_hash as `0x${string}`,
		settled: row.settled === null ? null : JSON.parse(String(row.settled)),
		settledTx: row.settled_tx as `0x${string}` | null,
		isVoided: row.is_voided === 1,
		entryCount: Number(row.entry_count),
		purchaseCount: Number(row.purchase_count),
	};
}

function toEntryRecord(row: Row): EntryRecord {
	return {
		...commonOf(row),
		entryId: row.entry_id as string,
		committed: JSON.parse(String(row.data)),
		committedTx: row.tx_hash as `0x${string}`,
		sold: Number(row.sold),
		revealed: row.revealed === null ? null : JSON.parse(String(row.revealed)),
		isMarkedUnrevealed: row.is_marked === 1,
	};
}
