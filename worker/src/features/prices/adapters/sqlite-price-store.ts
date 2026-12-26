import type { SqliteDatabase } from "@youknow/shared/db";
import { withLockTimeout } from "#/platform/sqlite/lock-timeout";
import type { Hex } from "../domain/price-set";
import type { PriceKey, PriceStore } from "../ports/price-store";

/** Short, because a step must end within 25 seconds. What was not saved is requested again. */
const LOCK_TIMEOUT_MS = 1_000;

export function createSqlitePriceStore(db: SqliteDatabase): PriceStore {
  const select = db.prepare(
    "SELECT data FROM price_updates WHERE chain_id = ? AND market = ? AND round_id = ? AND boundary = ?",
  );
  const insert = db.prepare(
    `INSERT OR REPLACE INTO price_updates (chain_id, market, round_id, boundary, second, data, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const columns = ({ deployment, roundId, boundary }: PriceKey) =>
    [deployment.chainId, deployment.market, String(roundId), boundary] as const;

  const load = (key: PriceKey): Hex[] | undefined => {
    const row = select.get(...columns(key));
    return row && (JSON.parse(String(row.data)) as Hex[]);
  };

  return {
    has: (key) => load(key) !== undefined,
    load,
    save: (key, second, data, now) => {
      withLockTimeout(db, LOCK_TIMEOUT_MS, () =>
        insert.run(...columns(key), second, JSON.stringify(data), now),
      );
    },
  };
}
