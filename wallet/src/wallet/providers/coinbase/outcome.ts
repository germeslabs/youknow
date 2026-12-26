import { type ErrorCode, refuse } from "#/contracts/public";

/** Everything that can be said about a failed read. Coinbase's own words stop at the session: they can name the project. */
export type CdpFailure =
  /** The CLI has ended, is silent or has answered no JSON. The host closes the connection then. */
  | "disconnected"
  | "malformed"
  | "unknown_shape"
  | "cancelled"
  /** The approval ended while the CLI was signing. */
  | "expired"
  | "key_refused"
  /** A policy at Coinbase does not allow this signature. */
  | "policy_refused"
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
  disconnected: "provider_unavailable",
  malformed: "provider_unavailable",
  unknown_shape: "provider_unavailable",
  cancelled: "cancelled",
  expired: "consent_expired",
  key_refused: "provider_unavailable",
  policy_refused: "policy_denied",
  not_found: "not_found",
  rate_limited: "rate_limited",
  request_failed: "provider_unavailable",
};

export const refuseFor = (failure: CdpFailure) => refuse(codes[failure]);
