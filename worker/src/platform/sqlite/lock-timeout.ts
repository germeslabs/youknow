import type { SqliteDatabase } from "@youknow/shared/db";

/**
 * Runs `work` with another limit on the wait for a locked database. `node:sqlite` stops the whole process while it waits:
 * timers, signals and the renewal of the lease too. So a write that is repeated soon anyway should give up early. Must not
 * be called inside a transaction.
 */
export function withLockTimeout<Result>(
  db: SqliteDatabase,
  ms: number,
  work: () => Result,
): Result {
  const usual = Number(db.prepare("PRAGMA busy_timeout").get()?.timeout);
  db.exec(`PRAGMA busy_timeout = ${ms}`);
  try {
    return work();
  } finally {
    db.exec(`PRAGMA busy_timeout = ${usual}`);
  }
}
