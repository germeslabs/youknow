import type { Result } from "../public/errors";
import type { PurchaseState } from "../public/states";
import type { Reference } from "../public/values";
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
  payment: { orderId: string; nonce: Hex; value: bigint; deadlines: Deadlines } | undefined;
  txHash: Hex | undefined;
  opensAt: bigint | undefined;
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
   * the signature is handed over.
   */
  advance: (
    operationId: string,
    from: PurchaseState,
    to: PurchaseState,
    facts?: { txHash?: Hex; opensAt?: bigint },
  ) => Promise<Result<Operation>>;
  /** `not_found` also for an operation of another profile: a guessed id must not show that it exists. */
  read: (operationId: string, profile: ProfileKey) => Promise<Result<Operation>>;
  /** After a start: `submitted`, `queued` and `sent` become `pending_verification`, and earlier states `cancelled`. */
  recover: () => Promise<Result<readonly Operation[]>>;
};
