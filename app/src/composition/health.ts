import "server-only";
import { loadConfig } from "#/platform/config/config";
import { createSqliteDatabase } from "#/platform/sqlite/client";

export type Health = { status: "ok"; deployCheck: boolean };

/**
 * Reads the environment on every call, so it shows what the running deployment sees.
 * Throws when the database cannot be read: the deployment then rolls back to the previous version.
 */
export function getHealth(): Health {
	const config = loadConfig();
	if (config.dataStore === "sqlite") {
		const db = createSqliteDatabase(config.sqlitePath);
		try {
			db.prepare("SELECT count(*) FROM sqlite_master").get();
		} finally {
			db.close();
		}
	}
	return { status: "ok", deployCheck: config.hasDeployCheck };
}
