export type ProblemCode = "price_missing" | "pyth_key_rejected" | "pyth_unavailable";

/** Called with the present state as often as needed. Only a change is reported. */
export type ReportProblemFn = (
  code: ProblemCode,
  subject: string,
  isOpen: boolean,
  details?: Record<string, unknown>,
) => void;
