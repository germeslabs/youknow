import { type ErrorCode, refuse } from "#/contracts/public";

/** What goes wrong with the process. The names are those of `CliError` in `wallet/desktop/crates/coinbase`. */
export type ConnectionFailure =
  | "artifact_mismatch"
  | "not_started"
  | "refused"
  | "malformed"
  | "exited"
  | "timeout";

/** Everything that can be said about a failed read. Coinbase's own words stop at the session: they can name the project. */
export type CdpFailure =
  | ConnectionFailure
  | "unknown_shape"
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

const codes: Readonly<Record<CdpFailure, ErrorCode>> = {
  artifact_mismatch: "provider_unavailable",
  not_started: "provider_unavailable",
  refused: "provider_unavailable",
  unknown_shape: "provider_unavailable",
  malformed: "provider_unavailable",
  exited: "provider_unavailable",
  timeout: "provider_unavailable",
  cancelled: "cancelled",
  key_refused: "provider_unavailable",
  not_found: "not_found",
  rate_limited: "rate_limited",
  request_failed: "provider_unavailable",
};

export const refuseFor = (failure: CdpFailure) => refuse(codes[failure]);
