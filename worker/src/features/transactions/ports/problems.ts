export type ProblemCode =
  | "action_failing"
  | "foreign_transaction"
  | "gas_empty"
  | "gas_price_high"
  | "nonce_gap"
  | "rpc_behind"
  | "transaction_dropped"
  | "transaction_stuck";

/** Reports a problem once when it appears and once when it is gone. */
export type Problems = {
  report: (code: ProblemCode, subject: string, details?: Record<string, unknown>) => void;
  clear: (code: ProblemCode, subject: string) => void;
};
