export type ProblemCode = "rpc_behind" | "events_behind";

/** Called on every step with the present state. Only a change is reported. */
export type ReportProblemFn = (code: ProblemCode, subject: string, isOpen: boolean) => void;
