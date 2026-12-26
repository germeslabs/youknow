import type { SqliteDatabase } from "@youknow/shared/db";
import type { IClock } from "#/core/ports/clock";

const MAX_SILENCE_MS = 60_000;

/**
 * Whether the loop that sends payments finished a step in the last minute. A worker without wallet keys does not run
 * this loop and has no row for it, so it counts as silent.
 */
export function createWorkerStatus(db: SqliteDatabase, clock: IClock) {
	const find = db.prepare(
		"SELECT updated_at FROM worker_status WHERE name = 'relayer'",
	);
	return {
		canSendPayments: (): boolean => {
			const updatedAt = find.get()?.updated_at;
			return (
				updatedAt !== undefined &&
				clock.now().getTime() - Number(updatedAt) <= MAX_SILENCE_MS
			);
		},
	};
}
