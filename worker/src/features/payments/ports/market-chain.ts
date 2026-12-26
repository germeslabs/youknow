import type { Call, EventLog } from "../domain/action";
import type { Entry, Payment, QueuedPayment, Round } from "../domain/payment";

export type Block = { number: bigint; timestampMs: number };

/** What the check of a payment asks. */
export type CheckReads = Pick<MarketChain, "latestBlock" | "isAccounted" | "isUsed">;

/** Reads and encodes for the markets of `deployments.json`. Every read rejects when the node does not answer. */
export type MarketChain = {
  /** False when this worker does not know the contract, for example because the site is newer. */
  knows: (payment: Payment) => boolean;
  /** The same reads, cancelled when the signal aborts. */
  until: (signal: AbortSignal) => CheckReads;
  latestBlock: () => Promise<Block>;
  relayerBalance: (at: bigint) => Promise<bigint>;
  /** Nothing when the node does not know the round yet. */
  round: (payment: Payment, at: bigint) => Promise<Round | undefined>;
  /** The entry that a purchase pays for. Nothing when the node does not know it yet. */
  entry: (entryId: bigint, payment: Payment, at: bigint) => Promise<Entry | undefined>;
  /** The contract has made an entry or a purchase with this authorization, or has returned its money. */
  isAccounted: (payment: Payment, at: bigint) => Promise<boolean>;
  /** USDC has used the authorization, or the signer has cancelled it. */
  isUsed: (payment: Payment, at: bigint) => Promise<boolean>;
  encode: (payment: QueuedPayment) => Call;
  /** The entry that a mined transaction has made for this payment. */
  entryIn: (logs: readonly EventLog[], payment: Payment) => bigint | undefined;
};
