import type { SqliteDatabase } from "@youknow/shared/db";
import { inTransaction } from "#/platform/sqlite/transaction";
import type { Attempt, ClosedTransaction, Hex } from "../domain/transaction";
import type { TransactionStore } from "../ports/transaction-store";

/** Changes to other tables that must be saved together with the transaction, such as the state of a payment. */
export type TransactionHooks = {
  onFirstAttempt?: (attempt: Attempt) => void;
  /** Called again when a transaction was reopened after a chain reorganization and mined once more. */
  onClosed?: (transaction: ClosedTransaction) => void;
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

  const openAttempts = (): Attempt[] =>
    db
      .prepare(
        `SELECT hash, nonce, action_key, signed_bytes FROM transactions
         WHERE chain_id = ? AND wallet = ? AND state = 'open' ORDER BY rowid`,
      )
      .all(chainId, wallet)
      .map((row) => ({
        hash: row.hash as Hex,
        nonce: Number(row.nonce),
        actionKey: String(row.action_key),
        signedBytes: row.signed_bytes as Hex,
      }));

  return {
    openAttempts,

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
        const open = openAttempts();
        if (open.some((other) => other.nonce !== attempt.nonce)) return "another is open";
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
        if (open.length === 0) hooks.onFirstAttempt?.(attempt);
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
        const reopened = db
          .prepare(
            `UPDATE transactions SET state = 'open', block_number = NULL, closed_at = NULL
             WHERE chain_id = ? AND wallet = ? AND nonce = ? AND state <> 'superseded'`,
          )
          .run(chainId, wallet, nonce);
        return reopened.changes > 0 ? "reopened" : "not ours";
      }),
  };
}
