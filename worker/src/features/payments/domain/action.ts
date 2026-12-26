import type { Hex } from "./payment";

export type Call = { to: Hex; data: Hex; value: bigint };

export type EventLog = { address: Hex; topics: readonly Hex[]; data: Hex };

/** What the transaction queue needs to send a payment. */
export type PaymentAction = {
  key: string;
  call: Call;
  doneErrors: readonly string[];
  urgent: boolean;
  onRejected: (rejection: { reason: string; blockNumber: bigint }) => void;
};
