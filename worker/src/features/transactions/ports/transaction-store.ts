import type { Attempt, ClosedTransaction } from "../domain/transaction";

/** The stored transactions of one wallet. */
export type TransactionStore = {
  /** All attempts of the open transaction, the oldest first. */
  openAttempts: () => Attempt[];
  /** The last nonce that is known to be used, and the last known block with a transaction of this wallet, or 0. */
  lastUsed: () => { nonce: number; blockNumber: bigint } | undefined;
  /**
   * Saves an attempt before it is broadcast. Saves nothing when this worker has lost the lease, or when a transaction
   * with another nonce is open.
   */
  add: (attempt: Attempt, now: number) => "added" | "lease lost" | "another is open";
  close: (transaction: ClosedTransaction, now: number) => void;
};
