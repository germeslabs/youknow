import "server-only";
import { loadConfig } from "#/platform/config/config";
import { systemClock } from "#/platform/runtime/system-clock";
import { createSqliteDatabase } from "#/platform/sqlite/client";

export type Health = {
	status: "ok";
	deployCheck: boolean;
	/** Seconds since the last completed step of the slowest worker loop. Null when the worker has never run. */
	workerSilentSeconds: number | null;
	/** How old the newest complete copy of the contract events is. Null before the first full reading. */
	eventsBehindSeconds: number | null;
};

/**
 * Reads the environment on every call, so it shows what the running deployment sees.
 * A silent worker does not make the site unhealthy: a new version of the site would not help.
 * Throws when the database cannot be read: the deployment then rolls back to the previous version.
 */
export function getHealth(): Health {
	const config = loadConfig();
	const health: Health = {
		status: "ok",
		deployCheck: config.hasDeployCheck,
		workerSilentSeconds: null,
		eventsBehindSeconds: null,
	};
	if (config.dataStore !== "sqlite") return health;
	const db = createSqliteDatabase(config.sqlitePath);
	try {
		const now = systemClock.now().getTime() / 1000;
		// These two rows are not loops: an old 'payments_ready' means that payments are paused, not that the worker is silent.
		const worker = db
			.prepare(
				"SELECT min(updated_at) / 1000 AS time FROM worker_status WHERE name NOT IN ('lease', 'payments_ready')",
			)
			.get();
		const events = db
			.prepare("SELECT min(caught_up_to) AS time FROM cursors")
			.get();
		return {
			...health,
			workerSilentSeconds: secondsSince(now, worker?.time),
			eventsBehindSeconds: secondsSince(now, events?.time),
		};
	} finally {
		db.close();
	}
}

function secondsSince(now: number, time: unknown): number | null {
	return typeof time === "number" ? Math.max(0, Math.round(now - time)) : null;
}
