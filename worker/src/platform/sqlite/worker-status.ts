import type { SqliteDatabase } from "@youknow/shared/db";
import { withLockTimeout } from "./lock-timeout";

/** A lease that was not renewed for this long is free to take. */
export const LEASE_MS = 30_000;

/** For writes that are repeated soon anyway. */
const SHORT_LOCK_TIMEOUT_MS = 250;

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
  const result = withLockTimeout(db, SHORT_LOCK_TIMEOUT_MS, () =>
    db
      .prepare("UPDATE worker_status SET updated_at = ? WHERE name = 'lease' AND holder = ?")
      .run(now, holder),
  );
  return result.changes === 1;
}

export function holdsLease(db: SqliteDatabase, holder: string): boolean {
  return (
    db.prepare("SELECT 1 FROM worker_status WHERE name = 'lease' AND holder = ?").get(holder) !==
    undefined
  );
}

/** Lets the next worker start at once. Does nothing if another worker already has the lease. */
export function releaseLease(db: SqliteDatabase, holder: string): void {
  db.prepare("DELETE FROM worker_status WHERE name = 'lease' AND holder = ?").run(holder);
}

/** Deletes the rows of loops that do not run in this worker. Otherwise they would look like loops that hang. */
export function forgetOtherLoops(db: SqliteDatabase, loops: string[]): void {
  const names = JSON.stringify(["lease", ...loops]);
  db.prepare("DELETE FROM worker_status WHERE name NOT IN (SELECT value FROM json_each(?))").run(
    names,
  );
}

/**
 * Gives every loop a row before its first step. Without one, a loop that has never completed a step would not be missed.
 * An old row stays: a worker that crashes again and again must look silent.
 */
export function addMissingLoops(db: SqliteDatabase, loops: string[], now: number): void {
  db.prepare(
    `INSERT INTO worker_status (name, updated_at) SELECT value, ? FROM json_each(?) WHERE true
     ON CONFLICT (name) DO NOTHING`,
  ).run(now, JSON.stringify(loops));
}

/** When the slowest of these loops has completed its last step. */
export function oldestStep(db: SqliteDatabase, loops: string[]): number {
  const row = db
    .prepare(
      `SELECT min(updated_at) AS time FROM worker_status
       WHERE name IN (SELECT value FROM json_each(?))`,
    )
    .get(JSON.stringify(loops));
  return Number(row?.time ?? 0);
}

/**
 * Records that a loop has completed a step. Does nothing when `holder` has lost the lease meanwhile: the next worker may
 * not run this loop, and would then never touch the row again.
 */
export function saveStep(db: SqliteDatabase, holder: string, loop: string, now: number): void {
  withLockTimeout(db, SHORT_LOCK_TIMEOUT_MS, () =>
    db
      .prepare(
        `INSERT INTO worker_status (name, updated_at)
         SELECT ?, ? WHERE EXISTS (SELECT 1 FROM worker_status WHERE name = 'lease' AND holder = ?)
         ON CONFLICT (name) DO UPDATE SET updated_at = excluded.updated_at`,
      )
      .run(loop, now, holder),
  );
}
