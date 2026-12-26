import type { Attempt, ClosedTransaction, Hex } from "../domain/transaction";

/** The stored transactions of one wallet. */
export type TransactionStore = {
  /**
   * All attempts of the open transaction, the oldest first. After a chain reorganization two or more transactions can be
   * open. Then these are the attempts with the lowest nonce, because the others cannot be mined before it.
   */
  openAttempts: () => Attempt[];
  /** The hashes of every attempt to do this action with another nonce, whatever became of it. */
  otherAttempts: (actionKey: string, nonce: number) => Hex[];
  /** What the transaction with this nonce does, if it is ours. */
  actionOf: (nonce: number) => string | undefined;
  /** The last nonce that is known to be used, and the last known block with a transaction of this wallet, or 0. */
  lastUsed: () => { nonce: number; blockNumber: bigint } | undefined;
  /**
   * Saves an attempt before it is broadcast. Saves nothing when this worker has lost the lease, or when only
   * transactions with other nonces are open.
   */
  add: (attempt: Attempt, now: number) => "added" | "lease lost" | "another is open";
  /** Changes nothing when this worker has lost the lease: the next one closes the transaction itself. */
  close: (transaction: ClosedTransaction, now: number) => "closed" | "lease lost";
  /**
   * Opens the attempts of a mined transaction again after a chain reorganization dropped it. Not safe when the nonce was
   * superseded, is unknown, or a later transaction has the same action: then the action could be done twice.
   */
  reopen: (nonce: number) => "reopened" | "not safe" | "lease lost";
};
