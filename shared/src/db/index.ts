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

/** Opens the database file and creates whatever is missing, folders included. */
export function openDatabase(path = ":memory:"): SqliteDatabase {
	if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
	const db = new DatabaseSync(path);
	try {
		// The timeout goes first: switching to WAL can already meet a lock of the other process.
		db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
		db.exec(schema);
	} catch (error) {
		db.close();
		throw error;
	}
	return db;
}
