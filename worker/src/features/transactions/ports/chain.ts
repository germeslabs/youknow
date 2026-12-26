import type { Fees, GasPrice } from "../domain/fees";
import type { Call, EventLog, Hex } from "../domain/transaction";

export type Block = { number: bigint; timestampMs: number; baseFee: bigint };

export type Receipt = { succeeded: boolean; blockNumber: bigint; logs: readonly EventLog[] };

/**
 * `rejectedWith`: a contract refused the call, or the node could not run it (`byNode`). `unfunded`: the wallet cannot pay
 * for it.
 */
export type Simulation =
  | { gas: bigint }
  | { rejectedWith: string; byNode?: true }
  | { unfunded: true };

export type UnsignedTransaction = Call & { nonce: number; gas: bigint; fees: Fees };

export type SignedTransaction = { hash: Hex; signedBytes: Hex };

/**
 * One wallet on one chain. Every function rejects when the node does not answer or answers with an error of its own.
 * No error text holds signed bytes or call data.
 */
export type WalletChain = {
  address: Hex;
  latestBlock: () => Promise<Block>;
  priorityFee: () => Promise<GasPrice["priorityFee"]>;
  /** The number of mined transactions at this block, or with the waiting ones for `pending`. */
  transactionCount: (at: bigint | "pending") => Promise<number>;
  balance: (at: bigint) => Promise<bigint>;
  /** A call that cannot work is a result. An error means that the node did not answer. */
  simulate: (call: Call, at: bigint) => Promise<Simulation>;
  sign: (transaction: UnsignedTransaction) => Promise<SignedTransaction>;
  /** Signs the same call again with the same nonce and gas limit. */
  signAgain: (
    signedBytes: Hex,
    chooseFees: (previous: Fees) => Fees | undefined,
  ) => Promise<SignedTransaction | undefined>;
  /** What Base charges for publishing the transaction, on top of the gas. The node gets it without a signature. */
  dataFee: (transaction: UnsignedTransaction) => Promise<bigint>;
  broadcast: (signedBytes: Hex) => Promise<void>;
  receipt: (hash: Hex) => Promise<Receipt | undefined>;
};
