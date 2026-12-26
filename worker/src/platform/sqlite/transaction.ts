import type { SqliteDatabase } from "@youknow/shared/db";

/** Runs `work` in one write transaction: everything is saved, or nothing when it throws. */
export function inTransaction<Result>(db: SqliteDatabase, work: () => Result): Result {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
