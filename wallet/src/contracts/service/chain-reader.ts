import type { Result } from "../public/errors";
import type { Reference } from "../public/values";

type Hex = `0x${string}`;

export type ChainHead = { chainId: number; blockNumber: bigint; blockHash: Hex; time: bigint };

export type RoundOnChain = {
  roundId: bigint;
  start: bigint;
  end: bigint;
  assets: readonly Hex[];
  isVoided: boolean;
};

/** An id alone is not enough: after a reorganization it can belong to another forecast. */
export type EntryOnChain = {
  entryId: bigint;
  roundId: bigint;
  seller: Hex;
  commitHash: Hex;
  price: bigint;
  copiesLeft: bigint;
};

/**
 * Independent reads through our own node address, never through the market. All values of one snapshot are of one block.
 * `chain_unavailable` when the node is silent, behind or on another chain, `not_found` when there is no such object.
 */
export type ChainReader = {
  head: () => Promise<Result<ChainHead>>;
  /** Everything needed to check one purchase. */
  purchaseSnapshot: (request: PurchaseQuestion) => Promise<Result<PurchaseSnapshot>>;
  /** Whether an address has code. The first release supports only addresses without it. */
  hasCode: (address: Hex) => Promise<Result<boolean>>;
  usdcBalance: (address: Hex) => Promise<Result<bigint>>;
  /** Whether USDC has already used this authorization. */
  isNonceUsed: (owner: Hex, nonce: Hex) => Promise<Result<boolean>>;
};

export type PurchaseQuestion = { entry: Reference; buyer: Hex; nonce?: Hex };

export type PurchaseSnapshot = {
  /** The question that was asked. Whoever uses the answer compares both with the profile and the order. */
  buyer: Hex;
  nonce: Hex | undefined;
  head: ChainHead;
  market: Hex;
  usdc: Hex;
  round: RoundOnChain;
  entry: EntryOnChain;
  hasBought: boolean;
  buyerBalance: bigint;
  buyerHasCode: boolean;
  /** Undefined when no nonce was asked about. */
  isNonceUsed: boolean | undefined;
};
