import type { SqliteDatabase } from "@youknow/shared/db";
import { withLockTimeout } from "#/platform/sqlite/lock-timeout";
import { inTransaction } from "#/platform/sqlite/transaction";
import type { EventStore } from "../ports/event-store";

/**
 * Short, because the waits of all deployments add up and a step must end within 25 seconds: enough for three of them.
 * What was not saved is read again in the next step.
 */
const LOCK_TIMEOUT_MS = 1_000;

export function createSqliteEventStore(db: SqliteDatabase): EventStore {
  const selectCursor = db.prepare(
    "SELECT block_number, caught_up_to FROM cursors WHERE chain_id = ? AND market = ?",
  );
  const deleteEvents = db.prepare(
    "DELETE FROM events WHERE chain_id = ? AND market = ? AND block_number BETWEEN ? AND ?",
  );
  // A reorganized chain can move a transaction to a block of another range. Then its rows are still here, maybe under
  // other log indexes: those count the logs of the whole block. A transaction is in one block, so all of them are old.
  const deleteMoved = db.prepare(
    "DELETE FROM events WHERE chain_id = ? AND market = ? AND tx_hash = ?",
  );
  const insertEvent = db.prepare(
    `INSERT OR REPLACE INTO events
       (chain_id, market, block_number, block_time, tx_hash, log_index, name, round_id, entry_id, account, data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const moveCursor = db.prepare(
    `INSERT INTO cursors (chain_id, market, block_number) VALUES (?, ?, ?)
     ON CONFLICT (chain_id, market) DO UPDATE SET block_number = MAX(block_number, excluded.block_number)`,
  );
  const updateCaughtUp = db.prepare(
    `UPDATE cursors SET caught_up_to = MAX(COALESCE(caught_up_to, 0), ?) WHERE chain_id = ? AND market = ?`,
  );

  const write = (work: () => void) => withLockTimeout(db, LOCK_TIMEOUT_MS, work);

  return {
    loadCursor: ({ chainId, market }) => {
      const row = selectCursor.get(chainId, market);
      if (!row) return undefined;
      return {
        blockNumber: Number(row.block_number),
        caughtUpTo: row.caught_up_to === null ? null : Number(row.caught_up_to),
      };
    },
    replaceEvents: ({ chainId, market }, { from, to }, events, expectedCursor) =>
      write(() =>
        inTransaction(db, () => {
          const cursor = selectCursor.get(chainId, market)?.block_number;
          if (cursor !== expectedCursor) {
            throw new Error(
              "The cursor was changed from outside, starting over from what is stored",
            );
          }
          deleteEvents.run(chainId, market, from, to);
          for (const txHash of new Set(events.map((event) => event.txHash))) {
            deleteMoved.run(chainId, market, txHash);
          }
          for (const event of events) {
            insertEvent.run(
              chainId,
              market,
              event.blockNumber,
              event.blockTime,
              event.txHash,
              event.logIndex,
              event.name,
              event.roundId,
              event.entryId,
              event.account,
              JSON.stringify(event.data),
            );
          }
          moveCursor.run(chainId, market, to);
        }),
      ),
    saveCaughtUp: ({ chainId, market }, time) => {
      write(() => updateCaughtUp.run(time, chainId, market));
    },
  };
}
