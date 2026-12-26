import type { DatabaseSync } from "node:sqlite";

/** "YKWJ". Tells our file from a database of another program. */
const applicationId = 0x59_4b_57_4a;

/** Public data only. A signature, a credential, a forecast or a raw request has no column here. */
const version1 = `
CREATE TABLE operations (
  id              TEXT PRIMARY KEY,
  installation_id TEXT NOT NULL,
  profile_id      TEXT NOT NULL,
  generation      INTEGER NOT NULL,
  -- One start of the service. Only that start can have the signature in memory.
  run             TEXT NOT NULL,
  chain_id        INTEGER NOT NULL,
  market          TEXT NOT NULL,
  entry_id        INTEGER NOT NULL,
  buyer           TEXT NOT NULL,
  state           TEXT NOT NULL CHECK (state IN (
    'reserved', 'checked', 'awaiting_consent', 'submitted', 'queued', 'sent', 'pending_verification',
    'verified', 'refused', 'cancelled', 'not_charged', 'conflict')),
  order_id        TEXT,
  nonce           TEXT,
  -- USDC base units in decimal, because a uint128 does not fit into an integer of SQLite.
  value           TEXT,
  -- Of the checked order: after a reorganization the same id can be another forecast.
  seller          TEXT,
  commit_hash     TEXT,
  submit_before   INTEGER,
  valid_before    INTEGER,
  tx_hash         TEXT,
  opens_at        INTEGER,
  -- A code of errors.ts, never a text.
  reason          TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  -- Whatever may have been paid has the data needed to look for the payment.
  CHECK (state IN ('reserved', 'refused', 'cancelled') OR (
    order_id IS NOT NULL AND nonce IS NOT NULL AND value IS NOT NULL
    AND seller IS NOT NULL AND commit_hash IS NOT NULL
    AND submit_before IS NOT NULL AND valid_before IS NOT NULL))
) STRICT;

-- One payment for a buyer and an entry, whichever client or profile asks. The states are those of holdsReservation.
CREATE UNIQUE INDEX one_live_purchase ON operations (chain_id, market, entry_id, buyer)
  WHERE state NOT IN ('refused', 'cancelled', 'not_charged');

-- The market is not in the key: two markets of a chain can use the same USDC, which counts nonces for each buyer.
CREATE UNIQUE INDEX one_live_nonce ON operations (chain_id, buyer, nonce)
  WHERE nonce IS NOT NULL AND state NOT IN ('refused', 'cancelled', 'not_charged');
`;

/** Migration `n` brings the schema from version `n` to `n + 1`. Never edit one that was released. */
export const migrations: readonly string[] = [version1];

export type Migrated = "ready" | "missing" | "foreign" | "newer";

/**
 * Brings the schema up to date. The version changes in the same transaction as the tables, so an interrupted migration
 * leaves the schema before it.
 */
export function migrate(db: DatabaseSync, mayCreate: boolean): Migrated {
  // The exclusive mode keeps the lock after the commit. Set before the lock is ours, it would also keep the shared lock of
  // a failed attempt, and two services that start together would block each other until their timeout.
  db.exec("BEGIN EXCLUSIVE; PRAGMA locking_mode = EXCLUSIVE");
  try {
    const found = check(db, mayCreate);
    if (found.result === "ready" && found.version < migrations.length) {
      for (const migration of migrations.slice(found.version)) db.exec(migration);
      db.exec(
        `PRAGMA application_id = ${applicationId}; PRAGMA user_version = ${migrations.length}`,
      );
    }
    db.exec("COMMIT");
    return found.result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

function check(db: DatabaseSync, mayCreate: boolean): { result: Migrated; version: number } {
  const version = readNumber(db, "PRAGMA user_version", "user_version");
  const application = readNumber(db, "PRAGMA application_id", "application_id");
  if (version === 0 && application === 0) {
    const tables = readNumber(db, "SELECT count(*) AS tables FROM sqlite_schema", "tables");
    if (tables > 0) return { result: "foreign", version };
    return { result: mayCreate ? "ready" : "missing", version };
  }
  if (application !== applicationId || version < 1) return { result: "foreign", version };
  return { result: version > migrations.length ? "newer" : "ready", version };
}

const readNumber = (db: DatabaseSync, sql: string, column: string) =>
  Number(db.prepare(sql).get()?.[column]);
