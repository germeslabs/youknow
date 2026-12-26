import type { Deployment } from "@youknow/shared";

type Hex = `0x${string}`;

/** `not ready` is also the answer for somebody who has not bought the entry. */
export type RefundState = "ready" | "refunded" | "not ready";

export type ClaimQuestion = { entryId: bigint; buyers: Hex[] };

export type ClaimAnswer = {
  entryId: bigint;
  refunds: { buyer: Hex; state: RefundState }[];
  isPayoutReady: boolean;
};

export type ClaimReader = {
  /** What the contract says at this block, in the order of the questions. */
  claimable: (
    deployment: Deployment,
    questions: ClaimQuestion[],
    blockNumber: bigint,
  ) => Promise<ClaimAnswer[]>;
  /** From the stored events, because the contract has no list. Some may be missing for a while. */
  buyersOf: (deployment: Deployment, entryId: bigint) => Hex[];
};
