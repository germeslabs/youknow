import { type ErrorCode, refuse } from "#/contracts/public";

/** Everything that can be said about a failed read. Coinbase's own words stay in the child: they can name the project. */
export type CdpFailure =
  | "artifact_mismatch"
  | "not_started"
  | "unknown_shape"
  | "malformed"
  | "exited"
  | "timeout"
  | "cancelled"
  | "key_refused"
  | "not_found"
  | "rate_limited"
  | "request_failed";

export type Outcome<Value> = { ok: true; value: Value } | { ok: false; failure: CdpFailure };

export const done = <Value>(value: Value): Outcome<Value> => ({ ok: true, value });
export const failed = (failure: CdpFailure): { ok: false; failure: CdpFailure } => ({
  ok: false,
  failure,
});

/** There is no public code for "Coinbase does not answer" yet, so most failures are `internal`. */
const codes: Readonly<Record<CdpFailure, ErrorCode>> = {
  artifact_mismatch: "internal",
  not_started: "internal",
  unknown_shape: "internal",
  malformed: "internal",
  exited: "internal",
  timeout: "internal",
  cancelled: "cancelled",
  key_refused: "internal",
  not_found: "not_found",
  rate_limited: "rate_limited",
  request_failed: "internal",
};

export const refuseFor = (failure: CdpFailure) => refuse(codes[failure]);
