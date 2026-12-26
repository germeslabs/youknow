import type { ErrorCode, Result } from "../public/errors";
import type { PurchaseState } from "../public/states";
import type { Reference } from "../public/values";
import type { PaymentEvidence } from "./chain-reader";
import type { Deadlines } from "./deadlines";
import type { ProfileKey } from "./profile";

type Hex = `0x${string}`;

/** Survives a restart. Never holds a signature, a credential, a forecast or a raw request. */
export type Operation = {
  operationId: string;
  profile: ProfileKey;
  entry: Reference;
  buyer: Hex;
  state: PurchaseState;
  /** Known from `checked` on. */
  payment:
    | {
        orderId: string;
        nonce: Hex;
        value: bigint;
        /** Of the checked order. The outcome has to be about the same forecast. */
        seller: Hex;
        commitHash: Hex;
        deadlines: Deadlines;
      }
    | undefined;
  txHash: Hex | undefined;
  opensAt: bigint | undefined;
  /** Why it was refused or cancelled. The agent has its answer long before that. */
  reason: ErrorCode | undefined;
};

/** What the chain says about a payment that may have been charged. */
export type Settlement =
  | { state: "verified"; txHash: Hex }
  /** Money moved without the expected purchase. */
  | {
      state: "conflict";
      txHash: Hex;
      reason:
        | "unexpected_transfer"
        | "payment_not_accounted"
        | "no_matching_purchase"
        | "another_forecast";
    }
  /** This payment can never take money, or the money is back. */
  | {
      state: "not_charged";
      txHash: Hex | undefined;
      reason:
        | "authorization_expired"
        | "authorization_cancelled"
        | "bought_otherwise"
        | "payment_returned";
    }
  /** Not known yet. Ask again later. */
  | {
      state: "pending_verification";
      reason: "authorization_still_valid" | "awaiting_safe_block" | "awaiting_events";
    };

/**
 * One transactional file for all clients and profiles of this installation. A write that has returned `ok` is on the disk.
 * A failed write means `storage_unavailable`, and nothing may be sent after it.
 */
export type OperationStore = {
  /**
   * One operation holds a chain, market, buyer and entry, see `holdsReservation`. A repeat from the same profile gets the
   * existing one, so an agent that lost the answer finds its operation again. Another profile gets
   * `operation_in_progress`.
   */
  reserve: (request: {
    profile: ProfileKey;
    entry: Reference;
    buyer: Hex;
  }) => Promise<Result<{ operation: Operation; isNew: boolean }>>;
  /** Saves the checked order. A nonce that another live operation of this buyer has is refused with `order_mismatch`. */
  recordChecked: (
    operationId: string,
    payment: NonNullable<Operation["payment"]>,
  ) => Promise<Result<Operation>>;
  /**
   * Moves only along `purchaseMoves` and only from the state that the caller expects. `submitted` has to be saved before
   * the signature is handed over, and after `submitBefore` it is refused with `order_expired`. `verified`, `not_charged`
   * and `conflict` are refused here: only `settle` reaches them.
   */
  advance: (
    operationId: string,
    from: PurchaseState,
    to: PurchaseState,
    facts?: { txHash?: Hex; opensAt?: bigint; reason?: ErrorCode },
  ) => Promise<Result<Operation>>;
  /** Draws the conclusion from the chain and saves it. While nothing is proven, the operation stays as it is. */
  settle: (
    operationId: string,
    evidence: PaymentEvidence,
  ) => Promise<Result<{ operation: Operation; settlement: Settlement }>>;
  /** `not_found` also for an operation of another profile: a guessed id must not show that it exists. */
  read: (operationId: string, profile: ProfileKey) => Promise<Result<Operation>>;
  /** After a start, for the operations of earlier starts: `submitted`, `queued` and `sent` become `pending_verification`, and earlier states `cancelled`. */
  recover: () => Promise<Result<readonly Operation[]>>;
};
