import type { Hex, Payment, QueuedPayment } from "../domain/payment";

/** What the stored events say about a payment that the contract has accounted for. */
export type AccountedResult =
  | { found: "returned" }
  | { found: "entry or purchase"; entryId: bigint; txHash: Hex }
  | { found: "nothing" };

/**
 * Payments that the site has accepted. A change is saved only while this worker holds the lease, and says whether it was
 * saved.
 */
export type PaymentStore = {
  /** The one that expires first comes first. */
  queued: () => QueuedPayment[];
  /**
   * Payments whose end may have to be decided: open ones that expire before `time` (seconds since 1970), and failed ones,
   * because their authorization can still be used by others. A seller who signs the same order again uses the same
   * nonce, and then only the newest payment with it counts. Ordered by id, which never changes.
   */
  toCheck: (time: number) => Payment[];
  /** Tells the site that payments can be sent now. Without this for a minute it accepts no new ones. */
  saveReady: (now: number) => void;
  /** The stored forecast for exactly this market, round, seller and hash. */
  forecastOf: (payment: Payment) => { probs: readonly number[]; matches: boolean } | undefined;
  /** The last block whose events are stored. */
  eventsUpTo: (payment: Payment) => bigint | undefined;
  accountedResult: (payment: Payment) => AccountedResult;
  /** Leaves a payment that is done as it is. */
  fail: (id: string, reason: string) => boolean;
  /**
   * Ends only a payment that is still `queued`. An answer of the node can come after the step has run out of time, and
   * by then another step may have sent the payment.
   */
  refuse: (id: string, reason: string) => boolean;
  complete: (id: string, result: { entryId: bigint; txHash: Hex }) => boolean;
};

/** Changes that the transaction queue makes inside its own database transaction, together with its own rows. */
export type PaymentChanges = {
  find: (id: string) => Payment | undefined;
  /** False when the payment is not `queued` any more. */
  markSent: (id: string) => boolean;
  /**
   * Whatever the state was: the money has moved. When the same order was signed again in the meantime, the live payment
   * with this nonce is the one that is done.
   */
  markDone: (id: string, result: { entryId: bigint; txHash: Hex }) => void;
  /** Changes only a `sent` payment. One that has expired in the meantime stays `failed`. */
  requeue: (id: string) => void;
  /**
   * The transaction that made it `done` or `queued` is on its way again. When `markDone` closed another payment with this
   * nonce, that one goes back to `queued`.
   */
  markSentAgain: (id: string, previous: "done" | "queued") => void;
};
