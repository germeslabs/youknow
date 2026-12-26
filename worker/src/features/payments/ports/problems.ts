export type PaymentProblem =
  /** USDC has used an authorization that the market has not accounted for. A person returns the money. */
  | "payment_intercepted"
  /** The contract has accounted for a payment, and the stored events do not say how. */
  | "payment_unclear"
  /** The relayer keeps its last ETH for reveals, refunds and payouts. */
  | "payments_paused"
  /** The site has accepted a payment for a contract that this worker does not know. Update the worker. */
  | "unknown_market";

/** Reports a problem once when it appears and once when it is gone. */
export type Problems = {
  report: (code: PaymentProblem, subject: string, details?: Record<string, unknown>) => void;
  clear: (code: PaymentProblem, subject: string) => void;
};
