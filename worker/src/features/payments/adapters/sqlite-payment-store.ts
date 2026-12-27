import { belongsToEntry } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import { inTransaction } from "#/platform/sqlite/transaction";
import { actionKeyOf, type Hex, type Payment, type QueuedPayment } from "../domain/payment";
import type { PaymentChanges, PaymentStore } from "../ports/payment-store";

type Row = Record<string, unknown>;

const columns = `id, chain_id, market, kind, round_id, entry_id, commit_hash, price, collateral, from_address,
  valid_after, valid_before, nonce, state, reason, seller`;

export function createSqlitePaymentStore(deps: {
  db: SqliteDatabase;
  /** Asked inside the transaction that changes a payment. */
  holdsLease: () => boolean;
}): PaymentStore {
  const { db, holdsLease } = deps;

  const change = (sql: string, ...values: (string | null)[]) =>
    inTransaction(db, () => holdsLease() && db.prepare(sql).run(...values).changes > 0);

  return {
    queued: () =>
      db
        .prepare(
          `SELECT ${columns}, signature,
             (SELECT COUNT(DISTINCT t.nonce) FROM transactions t
              WHERE t.chain_id = payments.chain_id AND t.action_key = ? || payments.id AND t.state = 'reverted') AS reverts
           FROM payments WHERE state = 'queued' ORDER BY valid_before, created_at, id`,
        )
        .all(actionKeyOf(""))
        .map((row): QueuedPayment => ({
          ...toPayment(row),
          signature: row.signature as Hex,
          reverts: Number(row.reverts),
        })),

    toCheck: (time) =>
      db
        .prepare(
          `SELECT ${columns} FROM payments
           WHERE (state IN ('queued', 'sent') AND valid_before <= ?)
              OR (state = 'failed' AND COALESCE(reason, '') NOT IN ('returned', 'cancelled')
                AND NOT EXISTS (SELECT 1 FROM payments newer
                  WHERE newer.chain_id = payments.chain_id AND newer.from_address = payments.from_address
                    AND newer.nonce = payments.nonce AND newer.rowid > payments.rowid))
           ORDER BY id`,
        )
        .all(time)
        .map(toPayment),

    saveReady: (now) =>
      inTransaction(db, () => {
        if (!holdsLease()) return;
        db.prepare(
          `INSERT INTO worker_status (name, updated_at) VALUES ('payments_ready', ?)
           ON CONFLICT (name) DO UPDATE SET updated_at = excluded.updated_at`,
        ).run(now);
      }),

    forecastOf: ({ chainId, market, roundId, from, order }) => {
      if (order.kind !== "commit") return undefined;
      const row = db
        .prepare(
          `SELECT probs, salt FROM envelopes
           WHERE chain_id = ? AND market = ? AND commit_hash = ? AND round_id = ? AND seller = ?`,
        )
        .get(chainId, market, order.commitHash, String(roundId), from);
      if (!row) return undefined;
      const probs = JSON.parse(String(row.probs)) as number[];
      const forecast = { roundId, seller: from, probs, salt: row.salt as Hex };
      return {
        probs,
        matches: belongsToEntry(forecast, { roundId, seller: from, commitHash: order.commitHash }),
      };
    },

    eventsUpTo: ({ chainId, market }) => {
      const row = db
        .prepare("SELECT block_number FROM cursors WHERE chain_id = ? AND market = ?")
        .get(chainId, market);
      return row && BigInt(Number(row.block_number));
    },

    accountedResult: ({ chainId, market, roundId, from, nonce, order }) => {
      const returned = db
        .prepare(
          `SELECT 1 FROM events WHERE chain_id = ? AND market = ? AND account = ?
             AND name = 'InterceptedReturned' AND data ->> 'nonce' = ?`,
        )
        .get(chainId, market, from, nonce);
      if (returned) return { found: "returned" };
      const made =
        order.kind === "commit"
          ? db
              .prepare(
                `SELECT entry_id, tx_hash FROM events WHERE chain_id = ? AND market = ? AND account = ?
                   AND name = 'ForecastCommitted' AND round_id = ? AND data ->> 'commitHash' = ?`,
              )
              .get(chainId, market, from, String(roundId), order.commitHash)
          : db
              .prepare(
                `SELECT entry_id, tx_hash FROM events WHERE chain_id = ? AND market = ? AND account = ?
                   AND name = 'ForecastBought' AND entry_id = ?`,
              )
              .get(chainId, market, from, String(order.entryId));
      if (!made) return { found: "nothing" };
      return {
        found: "entry or purchase",
        entryId: BigInt(String(made.entry_id)),
        txHash: made.tx_hash as Hex,
      };
    },

    fail: (id, reason) =>
      change(
        "UPDATE payments SET state = 'failed', reason = ? WHERE id = ? AND state <> 'done'",
        reason.slice(0, 200),
        id,
      ),

    refuse: (id, reason) =>
      change(
        "UPDATE payments SET state = 'failed', reason = ? WHERE id = ? AND state = 'queued'",
        reason.slice(0, 200),
        id,
      ),

    complete: (id, { entryId, txHash }) =>
      change(
        "UPDATE payments SET state = 'done', reason = NULL, entry_id = ?, tx_hash = ? WHERE id = ?",
        String(entryId),
        txHash,
        id,
      ),
  };
}

/** Without transactions of its own: the caller has one open. */
export function createSqlitePaymentChanges(db: SqliteDatabase): PaymentChanges {
  return {
    find: (id) => {
      const row = db.prepare(`SELECT ${columns} FROM payments WHERE id = ?`).get(id);
      return row && toPayment(row);
    },
    markSent: (id) =>
      db.prepare("UPDATE payments SET state = 'sent' WHERE id = ? AND state = 'queued'").run(id)
        .changes > 0,
    markDone: (id, { entryId, txHash }) => {
      db.prepare(
        `UPDATE payments SET state = 'done', reason = NULL, entry_id = ?, tx_hash = ?
         WHERE id = COALESCE(
           (SELECT live.id FROM payments live JOIN payments own USING (chain_id, from_address, nonce)
            WHERE own.id = ? AND live.state <> 'failed'), ?)`,
      ).run(String(entryId), txHash, id, id);
    },
    requeue: (id) => {
      db.prepare("UPDATE payments SET state = 'queued' WHERE id = ? AND state = 'sent'").run(id);
    },
    markSentAgain: (id, previous) => {
      db.prepare(
        `UPDATE payments SET state = 'sent', tx_hash = NULL, entry_id = CASE kind WHEN 'buy' THEN entry_id END
         WHERE id = ? AND state = ?`,
      ).run(id, previous);
      if (previous !== "done") return;
      // `markDone` has closed the live payment with this nonce instead of this one. No transaction of its own is open.
      db.prepare(
        `UPDATE payments SET state = 'queued', tx_hash = NULL, entry_id = CASE kind WHEN 'buy' THEN entry_id END
         WHERE state = 'done' AND id <> ?1
           AND (chain_id, from_address, nonce) = (SELECT chain_id, from_address, nonce FROM payments WHERE id = ?1)`,
      ).run(id);
    },
  };
}

function toPayment(row: Row): Payment {
  const amount = (name: string) => BigInt(String(row[name]));
  return {
    id: String(row.id),
    chainId: Number(row.chain_id),
    market: row.market as Hex,
    roundId: amount("round_id"),
    from: row.from_address as Hex,
    validAfter: amount("valid_after"),
    validBefore: amount("valid_before"),
    nonce: row.nonce as Hex,
    state: row.state as Payment["state"],
    reason: row.reason as string | null,
    order:
      row.kind === "commit"
        ? {
            kind: "commit",
            commitHash: row.commit_hash as Hex,
            price: amount("price"),
            collateral: amount("collateral"),
          }
        : {
            kind: "buy",
            entryId: amount("entry_id"),
            price: amount("price"),
            commitHash: row.commit_hash as Hex,
            seller: row.seller as Hex,
          },
  };
}
