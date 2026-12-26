import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type SqliteDatabase = DatabaseSync;

/**
 * Every table of the database that the site and the worker share. Both create them on every start and may run
 * different versions for hours, so only add tables and nullable columns, in a form that is safe to run twice.
 */
const schema = `
	-- The row 'lease' says which worker may work. Every other row is a worker loop and the time of its last
	-- completed step. Times are milliseconds since 1970.
	CREATE TABLE IF NOT EXISTS worker_status (
		name TEXT PRIMARY KEY,
		holder TEXT,
		updated_at INTEGER NOT NULL
	) STRICT;
`;

/** How long a write waits for the other process. `node:sqlite` blocks the whole process meanwhile. */
export const LOCK_TIMEOUT_MS = 5000;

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
