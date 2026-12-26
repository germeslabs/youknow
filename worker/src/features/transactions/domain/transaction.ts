export type Hex = `0x${string}`;

export type Call = {
  to: Hex;
  data: Hex;
  value: bigint;
};

/** One thing to do on the contract. The code of rounds, payments and payouts decides which. */
export type Action = {
  /**
   * Says what is done, not how: `open:<market>:<start>:<duration>`. The same work always has the same key, and work that
   * can be done more than once needs a different key each time: a key that has succeeded is never sent again.
   */
  key: string;
  call: Call;
  /** Contract errors that mean that the work is already done, such as `RoundNotOpen`. */
  doneErrors: readonly string[];
  /** Work with a deadline is tried again sooner. */
  urgent: boolean;
  /** A contract refused the call at this block, and nothing was sent. Not called when the node is at fault. */
  onRejected?: (rejection: { reason: string; blockNumber: bigint }) => void;
  /** The transaction was mined and failed, although its simulation had passed. Not called for one from before a restart. */
  onReverted?: () => void;
};

export type EventLog = { address: Hex; topics: readonly Hex[]; data: Hex };

/** `replaced`: another attempt with the same nonce was mined. `superseded`: somebody else's transaction was. */
export type AttemptState = "open" | "succeeded" | "reverted" | "replaced" | "superseded";

/** A signed transaction. Attempts with the same wallet and nonce are one transaction: only one of them can be mined. */
export type Attempt = {
  hash: Hex;
  nonce: number;
  actionKey: string;
  /** Holds payment signatures and forecasts. Never write it to the log. */
  signedBytes: Hex;
};

export type Outcome = "succeeded" | "reverted" | "superseded";

/**
 * A closed transaction. `hash` is the attempt that was mined; nobody knows it when the nonce was taken by others. Later
 * reads must not be older than `blockNumber`, which has the transaction or, for `superseded`, shows the nonce as used.
 */
export type ClosedTransaction = {
  actionKey: string;
  nonce: number;
  outcome: Outcome;
  hash?: Hex;
  blockNumber: bigint;
  /** What the contracts have logged in the mined attempt. */
  logs?: readonly EventLog[];
};
