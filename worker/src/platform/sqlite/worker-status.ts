import { LOCK_TIMEOUT_MS, type SqliteDatabase } from "@youknow/shared/db";

/** A lease that was not renewed for this long is free to take. */
export const LEASE_MS = 30_000;

const SHORT_LOCK_TIMEOUT_MS = 250;

/**
 * Waiting for a lock stops timers, signals and the renewal of the lease. These writes are repeated soon anyway, so they
 * give up early. Must not be called inside a transaction.
 */
function withShortLockTimeout<Result>(db: SqliteDatabase, write: () => Result): Result {
  db.exec(`PRAGMA busy_timeout = ${SHORT_LOCK_TIMEOUT_MS}`);
  try {
    return write();
  } finally {
    db.exec(`PRAGMA busy_timeout = ${LOCK_TIMEOUT_MS}`);
  }
}

/** Takes the lease if it is free. Returns whether `holder` has it now. */
export function takeLease(db: SqliteDatabase, holder: string, now: number): boolean {
  const result = db
    .prepare(
      `INSERT INTO worker_status (name, holder, updated_at) VALUES ('lease', ?, ?)
       ON CONFLICT (name) DO UPDATE SET holder = excluded.holder, updated_at = excluded.updated_at
       WHERE worker_status.updated_at <= ?`,
    )
    .run(holder, now, now - LEASE_MS);
  return result.changes === 1;
}

/** Returns false when another worker has taken the lease. */
export function renewLease(db: SqliteDatabase, holder: string, now: number): boolean {
  const result = withShortLockTimeout(db, () =>
    db
      .prepare("UPDATE worker_status SET updated_at = ? WHERE name = 'lease' AND holder = ?")
      .run(now, holder),
  );
  return result.changes === 1;
}

/** Lets the next worker start at once. Does nothing if another worker already has the lease. */
export function releaseLease(db: SqliteDatabase, holder: string): void {
  db.prepare("DELETE FROM worker_status WHERE name = 'lease' AND holder = ?").run(holder);
}

/** Records that a loop has completed a step. */
export function saveStep(db: SqliteDatabase, loop: string, now: number): void {
  withShortLockTimeout(db, () =>
    db
      .prepare(
        `INSERT INTO worker_status (name, updated_at) VALUES (?, ?)
         ON CONFLICT (name) DO UPDATE SET updated_at = excluded.updated_at`,
      )
      .run(loop, now),
  );
}
