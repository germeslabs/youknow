import type { SqliteDatabase } from "@youknow/shared/db";
import { inTransaction } from "#/platform/sqlite/transaction";
import type { Attempt, ClosedTransaction, Hex } from "../domain/transaction";
import type { TransactionStore } from "../ports/transaction-store";

/** Changes to other tables that must be saved together with the transaction, such as the state of a payment. */
export type TransactionHooks = {
  onFirstAttempt?: (attempt: Attempt) => void;
  /** Called again when a transaction was reopened after a chain reorganization and mined once more. */
  onClosed?: (transaction: ClosedTransaction) => void;
  /** The result reported by `onClosed` is no longer true: the transaction is on its way again. */
  onReopened?: (transaction: {
    nonce: number;
    actionKey: string;
    previousOutcome: "succeeded" | "reverted";
  }) => void;
};

export function createSqliteTransactionStore(deps: {
  db: SqliteDatabase;
  chainId: number;
  wallet: Hex;
  /** Asked inside the transaction that stores the signed bytes. */
  holdsLease: () => boolean;
  hooks?: TransactionHooks;
}): TransactionStore {
  const { db, chainId, holdsLease, hooks = {} } = deps;
  const wallet = deps.wallet.toLowerCase();

  /** Every open attempt, the lowest nonce first. */
  const allOpen = (): Attempt[] =>
    db
      .prepare(
        `SELECT hash, nonce, action_key, signed_bytes FROM transactions
         WHERE chain_id = ? AND wallet = ? AND state = 'open' ORDER BY nonce, rowid`,
      )
      .all(chainId, wallet)
      .map((row) => ({
        hash: row.hash as Hex,
        nonce: Number(row.nonce),
        actionKey: String(row.action_key),
        signedBytes: row.signed_bytes as Hex,
      }));

  return {
    openAttempts: () => {
      const open = allOpen();
      return open.filter(({ nonce }) => nonce === open[0]?.nonce);
    },

    otherAttempts: (actionKey, nonce) =>
      db
        .prepare(
          "SELECT hash FROM transactions WHERE chain_id = ? AND wallet = ? AND action_key = ? AND nonce <> ?",
        )
        .all(chainId, wallet, actionKey, nonce)
        .map((row) => row.hash as Hex),

    actionOf: (nonce) => {
      const row = db
        .prepare(
          "SELECT action_key FROM transactions WHERE chain_id = ? AND wallet = ? AND nonce = ?",
        )
        .get(chainId, wallet, nonce);
      return row && String(row.action_key);
    },

    lastUsed: () => {
      const row = db
        .prepare(
          `SELECT MAX(nonce) AS nonce, MAX(block_number) AS block FROM transactions
           WHERE chain_id = ? AND wallet = ? AND state <> 'open'`,
        )
        .get(chainId, wallet);
      if (typeof row?.nonce !== "number") return undefined;
      return { nonce: row.nonce, blockNumber: BigInt(Number(row.block ?? 0)) };
    },

    add: (attempt, now) =>
      inTransaction(db, () => {
        if (!holdsLease()) return "lease lost";
        const open = allOpen();
        const isFirst = !open.some(({ nonce }) => nonce === attempt.nonce);
        if (isFirst && open.length > 0) return "another is open";
        db.prepare(
          `INSERT INTO transactions (chain_id, hash, wallet, nonce, action_key, signed_bytes, state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
        ).run(
          chainId,
          attempt.hash,
          wallet,
          attempt.nonce,
          attempt.actionKey,
          attempt.signedBytes,
          now,
        );
        if (isFirst) hooks.onFirstAttempt?.(attempt);
        return "added";
      }),

    close: (transaction, now) =>
      inTransaction(db, () => {
        if (!holdsLease()) return "lease lost";
        const { nonce, outcome, hash, blockNumber } = transaction;
        const closed = db
          .prepare(
            `UPDATE transactions SET state = ?, block_number = ?, closed_at = ?
             WHERE chain_id = ? AND wallet = ? AND nonce = ? AND state = 'open'`,
          )
          .run(
            outcome === "superseded" ? "superseded" : "replaced",
            Number(blockNumber),
            now,
            chainId,
            wallet,
            nonce,
          );
        if (closed.changes === 0) throw new Error(`no open transaction with nonce ${nonce}`);
        if (hash) {
          db.prepare("UPDATE transactions SET state = ? WHERE chain_id = ? AND hash = ?").run(
            outcome,
            chainId,
            hash,
          );
        }
        hooks.onClosed?.(transaction);
        return "closed";
      }),

    reopen: (nonce) =>
      inTransaction(db, () => {
        if (!holdsLease()) return "lease lost";
        const rows = db
          .prepare(
            `SELECT state, action_key FROM transactions
             WHERE chain_id = ? AND wallet = ? AND nonce = ? AND state IN ('succeeded', 'reverted')`,
          )
          .all(chainId, wallet, nonce);
        const mined = rows[0];
        if (!mined) return "not safe";
        const actionKey = String(mined.action_key);
        const repeated = db
          .prepare(
            "SELECT 1 FROM transactions WHERE chain_id = ? AND wallet = ? AND nonce > ? AND action_key = ?",
          )
          .get(chainId, wallet, nonce, actionKey);
        if (repeated) return "not safe";
        db.prepare(
          `UPDATE transactions SET state = 'open', block_number = NULL, closed_at = NULL
           WHERE chain_id = ? AND wallet = ? AND nonce = ?`,
        ).run(chainId, wallet, nonce);
        hooks.onReopened?.({
          nonce,
          actionKey,
          previousOutcome: mined.state === "succeeded" ? "succeeded" : "reverted",
        });
        return "reopened";
      }),
  };
}
