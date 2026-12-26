import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type SqliteDatabase = DatabaseSync;

/**
 * Every table of the database that the site and the worker share. Both create them on every start and may run
 * different versions for hours, so only add tables and nullable columns, in a form that is safe to run twice.
 */
const schema = `
	-- Forecasts that sellers gave to the server, saved by the site before the entry exists. probs is a JSON array of basis
	-- points. SECRET until the forecast is revealed: never log or show probs and salt. created_at is in milliseconds.
	CREATE TABLE IF NOT EXISTS envelopes (
		chain_id INTEGER NOT NULL,
		market TEXT NOT NULL,
		commit_hash TEXT NOT NULL,
		round_id TEXT NOT NULL,
		seller TEXT NOT NULL,
		probs TEXT NOT NULL,
		salt TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		PRIMARY KEY (chain_id, market, commit_hash)
	) STRICT;
	CREATE INDEX IF NOT EXISTS envelopes_by_round ON envelopes (chain_id, market, round_id);

	-- Signed payments. The site adds a row as 'queued', then only the worker changes it: to 'sent', 'done' or 'failed'
	-- with a reason. After a chain reorganization it can move back, from 'done' to 'sent' and from 'sent' to 'queued'.
	-- id is random, because anyone who knows it can read the state. entry_id is empty for a commit until it is done.
	-- For a purchase, round_id, commit_hash, seller and price say which forecast the buyer agreed to pay for: after a
	-- chain reorganization the same entry_id can belong to another one, and then the payment must not be sent. seller
	-- is empty for a commit, collateral for a purchase. valid_after and valid_before are in seconds, as in the
	-- signature, created_at is in milliseconds. Never log or show the signature.
	CREATE TABLE IF NOT EXISTS payments (
		id TEXT PRIMARY KEY,
		chain_id INTEGER NOT NULL,
		market TEXT NOT NULL,
		kind TEXT NOT NULL CHECK (kind IN ('commit', 'buy')),
		round_id TEXT NOT NULL,
		entry_id TEXT,
		commit_hash TEXT NOT NULL,
		seller TEXT,
		price TEXT NOT NULL,
		collateral TEXT,
		from_address TEXT NOT NULL,
		valid_after INTEGER NOT NULL,
		valid_before INTEGER NOT NULL,
		nonce TEXT NOT NULL,
		signature TEXT NOT NULL,
		state TEXT NOT NULL CHECK (state IN ('queued', 'sent', 'done', 'failed')),
		reason TEXT,
		tx_hash TEXT,
		created_at INTEGER NOT NULL,
		CHECK ((kind = 'buy') = (seller IS NOT NULL)),
		CHECK (kind = 'commit' OR entry_id IS NOT NULL),
		CHECK ((kind = 'commit') = (collateral IS NOT NULL))
	) STRICT;
	CREATE INDEX IF NOT EXISTS payments_by_state ON payments (state);
	-- The nonce of a commit depends only on the order. A seller whose payment failed signs the same nonce again with a later
	-- valid_before, and that is a new row. The newest row of a nonce has the highest rowid.
	CREATE UNIQUE INDEX IF NOT EXISTS payments_by_nonce ON payments (chain_id, from_address, nonce) WHERE state <> 'failed';
	-- The index above leaves out failed rows. Without this one, the worker's search for a newer row of the same nonce would
	-- read the whole table for each failed payment.
	CREATE INDEX IF NOT EXISTS payments_by_nonce_all ON payments (chain_id, from_address, nonce);

	-- Orders that MCP prepared for signing: only the site uses them. An order reserves nothing. With the signature of its
	-- wallet it becomes a payment with the same nonce, so signing it twice is still one payment. entry_id is empty for a
	-- commit. commit_hash and seller are as in payments: they say which forecast a buyer has seen. amount is what is paid:
	-- the collateral or the price. Times are as in payments.
	CREATE TABLE IF NOT EXISTS orders (
		id TEXT PRIMARY KEY,
		chain_id INTEGER NOT NULL,
		market TEXT NOT NULL,
		kind TEXT NOT NULL CHECK (kind IN ('commit', 'buy')),
		round_id TEXT NOT NULL,
		entry_id TEXT,
		wallet TEXT NOT NULL,
		amount TEXT NOT NULL,
		price TEXT NOT NULL,
		commit_hash TEXT NOT NULL,
		seller TEXT,
		valid_after INTEGER NOT NULL,
		valid_before INTEGER NOT NULL,
		nonce TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		CHECK ((kind = 'buy') = (seller IS NOT NULL))
	) STRICT;

	-- The row 'lease' says which worker may work. The row 'payments_ready' has the last time when the worker could send a
	-- payment: the site accepts none without a fresh one. Every other row is a worker loop and the time of its last
	-- completed step. Times are milliseconds since 1970.
	CREATE TABLE IF NOT EXISTS worker_status (
		name TEXT PRIMARY KEY,
		holder TEXT,
		updated_at INTEGER NOT NULL
	) STRICT;

	-- Problems of the worker. A row is open while resolved_at is empty. The site shows only the codes of open ones, because
	-- its health page is public: subject can hold addresses. Times are milliseconds since 1970.
	CREATE TABLE IF NOT EXISTS worker_problems (
		code TEXT NOT NULL,
		subject TEXT NOT NULL,
		since INTEGER NOT NULL,
		resolved_at INTEGER,
		PRIMARY KEY (code, subject)
	) STRICT;

	-- Events of the market contracts. Only the worker writes them, and it can read them again from the chain.
	-- round_id and entry_id are decimal strings, so sort by block_number and log_index.
	-- account is the seller, buyer or authorizer. data holds all arguments as JSON, integers as decimal strings.
	-- block_time is in seconds since 1970, as in the contract.
	CREATE TABLE IF NOT EXISTS events (
		chain_id INTEGER NOT NULL,
		market TEXT NOT NULL,
		block_number INTEGER NOT NULL,
		block_time INTEGER NOT NULL,
		tx_hash TEXT NOT NULL,
		log_index INTEGER NOT NULL,
		name TEXT NOT NULL,
		round_id TEXT,
		entry_id TEXT,
		account TEXT,
		data TEXT NOT NULL,
		PRIMARY KEY (chain_id, tx_hash, log_index)
	) STRICT;
	CREATE INDEX IF NOT EXISTS events_by_block ON events (chain_id, market, block_number, log_index);
	CREATE INDEX IF NOT EXISTS events_by_name ON events (name, block_number, log_index);
	-- Lets the site find the few rounds that have not ended without reading all the past ones.
	CREATE INDEX IF NOT EXISTS rounds_by_end ON events (CAST(json_extract(data, '$.end') AS INTEGER))
		WHERE name = 'RoundOpened';
	CREATE INDEX IF NOT EXISTS events_by_round ON events (chain_id, market, round_id);
	CREATE INDEX IF NOT EXISTS events_by_entry ON events (chain_id, market, entry_id);
	CREATE INDEX IF NOT EXISTS events_by_account ON events (chain_id, market, account);

	-- block_number is the last block whose events are stored. caught_up_to is the time of the latest block at the last
	-- moment when everything was read, in seconds since 1970.
	CREATE TABLE IF NOT EXISTS cursors (
		chain_id INTEGER NOT NULL,
		market TEXT NOT NULL,
		block_number INTEGER NOT NULL,
		caught_up_to INTEGER,
		PRIMARY KEY (chain_id, market)
	) STRICT;

	-- Signed Pyth prices for the start and the end of a round. data is a JSON array of hex strings: startData or endData of
	-- settleRound. second is the time of the boundary in seconds since 1970, created_at is in milliseconds.
	CREATE TABLE IF NOT EXISTS price_updates (
		chain_id INTEGER NOT NULL,
		market TEXT NOT NULL,
		round_id TEXT NOT NULL,
		boundary TEXT NOT NULL CHECK (boundary IN ('start', 'end')),
		second INTEGER NOT NULL,
		feeds TEXT NOT NULL,
		data TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		PRIMARY KEY (chain_id, market, round_id, boundary)
	) STRICT;

	-- Rounds that a person asked for with the worker's command. The command adds a row as 'queued', and the worker changes
	-- it to 'done' with round_id or to 'failed' with a reason. start is in seconds since 1970, created_at in milliseconds.
	CREATE TABLE IF NOT EXISTS round_requests (
		id TEXT PRIMARY KEY,
		chain_id INTEGER NOT NULL,
		market TEXT NOT NULL,
		template TEXT NOT NULL,
		start INTEGER NOT NULL,
		state TEXT NOT NULL CHECK (state IN ('queued', 'done', 'failed')),
		reason TEXT,
		round_id TEXT,
		created_at INTEGER NOT NULL
	) STRICT;

	-- One row for each signed attempt of the worker's wallets, saved before it is broadcast. Attempts of one transaction
	-- share the wallet and the nonce. state is open, succeeded, reverted, replaced (another attempt was mined) or
	-- superseded (a transaction that is not in the table took the nonce). block_number is the block that has the
	-- transaction or shows the nonce as used. signed_bytes hold payment signatures and forecasts: never log or show them.
	-- Times are milliseconds since 1970.
	CREATE TABLE IF NOT EXISTS transactions (
		chain_id INTEGER NOT NULL,
		hash TEXT NOT NULL,
		wallet TEXT NOT NULL,
		nonce INTEGER NOT NULL,
		action_key TEXT NOT NULL,
		signed_bytes TEXT NOT NULL,
		state TEXT NOT NULL,
		block_number INTEGER,
		created_at INTEGER NOT NULL,
		closed_at INTEGER,
		PRIMARY KEY (chain_id, hash)
	) STRICT;
`;

const LOCK_TIMEOUT_MS = 5000;

/**
 * Only changes a new or restored file. SQLite does not apply `busy_timeout` here: when the site and the worker start
 * together, one of them fails at once. So wait and try again.
 */
function switchToWal(db: SqliteDatabase): void {
	const deadline = Date.now() + LOCK_TIMEOUT_MS;
	while (true) {
		try {
			db.exec("PRAGMA journal_mode = WAL");
			return;
		} catch (error) {
			const isLocked = error instanceof Error && error.message.includes("database is locked");
			if (!isLocked || Date.now() > deadline) throw error;
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
		}
	}
}

/** Opens the database file and creates whatever is missing, folders included. */
export function openDatabase(path = ":memory:"): SqliteDatabase {
	if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
	const db = new DatabaseSync(path);
	try {
		db.exec(`PRAGMA busy_timeout = ${LOCK_TIMEOUT_MS}`);
		switchToWal(db);
		db.exec(schema);
	} catch (error) {
		db.close();
		throw error;
	}
	return db;
}

/**
 * Runs `work` on one state of the database: what another process saves in between is not seen. It must not wait for
 * anything, because other requests use the same connection. Writers are not blocked.
 */
export function inSnapshot<Result>(db: SqliteDatabase, work: () => Result): Result {
	return runBetween(db, "BEGIN", work);
}

/** Runs `work` in one write transaction: everything is saved, or nothing when it throws. */
export function inTransaction<Result>(db: SqliteDatabase, work: () => Result): Result {
	return runBetween(db, "BEGIN IMMEDIATE", work);
}

function runBetween<Result>(db: SqliteDatabase, begin: string, work: () => Result): Result {
	db.exec(begin);
	try {
		const result = work();
		db.exec("COMMIT");
		return result;
	} catch (error) {
		if (db.isTransaction) db.exec("ROLLBACK");
		throw error;
	}
}
