import type { SqliteDatabase } from "@youknow/shared/db";
import type { IClock } from "#/core/ports/clock";

const MAX_SILENCE_MS = 60_000;

/**
 * Whether the worker could send a payment in the last minute. It renews the row only then: not without wallet keys or
 * gas, and not behind a stuck transaction. Without the row payments are paused.
 */
export function createWorkerStatus(db: SqliteDatabase, clock: IClock) {
	const find = db.prepare(
		`SELECT updated_at FROM worker_status WHERE name = 'payments_ready'
		AND NOT EXISTS (
			SELECT 1 FROM worker_problems WHERE code = 'no_wallet_keys' AND resolved_at IS NULL
		)`,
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
