import type { Result } from "../public/errors";
import type { Reference } from "../public/values";
import type { PurchaseSnapshot } from "./chain-reader";
import type { Deadlines } from "./deadlines";
import type { Listing, Quote } from "./market";
import type { PolicyScope } from "./policy-verifier";
import type { Profile } from "./profile";

type Hex = `0x${string}`;

declare const checked: unique symbol;

/** The fields of USDC's `TransferWithAuthorization`, in the order in which they are signed. */
export type TransferAuthorization = {
  from: Hex;
  to: Hex;
  value: bigint;
  validAfter: 0n;
  validBefore: bigint;
  nonce: Hex;
};

/** Frozen. Only an `OrderValidator` makes it, so nothing else can be passed on to be signed. */
export type CheckedOrder = {
  readonly [checked]: true;
  readonly orderId: string;
  readonly entry: Readonly<Reference>;
  readonly roundId: bigint;
  readonly seller: Hex;
  readonly commitHash: Hex;
  readonly usdc: Hex;
  readonly authorization: Readonly<TransferAuthorization>;
  readonly deadlines: Readonly<Deadlines>;
};

export type OrderQuestion = {
  request: { entry: Reference; maxPrice: bigint };
  profile: Profile & { address: Hex };
  quote: Quote;
  /** Of the same moment as the quote. `not_for_sale` when the market cannot deliver the forecast. */
  listing: Listing;
  policy: PolicyScope;
  chain: PurchaseSnapshot;
};

/**
 * Pure: the same question has the same answer, and the only time is `chain.head.time`. Called for the quote, after the
 * consent and right before the first submission. Then `isSameOrder` compares the results.
 */
export type OrderValidator = {
  check: (question: OrderQuestion) => Result<CheckedOrder>;
  isSameOrder: (one: CheckedOrder, other: CheckedOrder) => boolean;
};
