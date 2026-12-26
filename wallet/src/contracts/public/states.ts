import { z } from "zod";

/** The wallet profile and a purchase have separate states: a locked wallet can have an unsettled purchase. */

export const profileStates = [
  "unconfigured",
  /** Credentials are staged. */
  "importing",
  "choosing_address",
  "verifying_policy",
  /** The only state in which a purchase or an opening may start. */
  "ready",
  /** Reads only: isolation, the store or the policy is not proven. */
  "blocked",
  /** Both survive a restart. */
  "disabled",
  "delete_pending",
] as const;
export type ProfileState = (typeof profileStates)[number];
export const profileStateSchema = z.enum(profileStates);

/**
 * A change of the user, the policy or the profile and a lock lead to `blocked`, and from there only to new checks or, when
 * the stored credentials are damaged, to a new import.
 */
export const profileMoves: Readonly<Record<ProfileState, readonly ProfileState[]>> = {
  unconfigured: ["importing"],
  importing: ["choosing_address", "unconfigured", "blocked", "delete_pending"],
  choosing_address: ["verifying_policy", "unconfigured", "blocked", "disabled", "delete_pending"],
  verifying_policy: ["ready", "blocked", "disabled", "delete_pending"],
  ready: ["verifying_policy", "blocked", "disabled", "delete_pending"],
  blocked: ["importing", "choosing_address", "verifying_policy", "disabled", "delete_pending"],
  disabled: ["choosing_address", "delete_pending"],
  delete_pending: ["unconfigured"],
};

export const purchaseStates = [
  "reserved",
  "checked",
  "awaiting_consent",
  /** Saved BEFORE the signature leaves the service. From here on money may move. */
  "submitted",
  "queued",
  "sent",
  /** After a restart or a lost answer: only reads of the market and the chain may follow. */
  "pending_verification",
  "verified",
  /** Ended before `submitted`: nothing was sent. */
  "refused",
  "cancelled",
  /** The chain proves that the authorization ended unused. */
  "not_charged",
  /** Money moved without the expected purchase. A person decides, and the entry stays reserved. */
  "conflict",
] as const;
export type PurchaseState = (typeof purchaseStates)[number];
export const purchaseStateSchema = z.enum(purchaseStates);

export const purchaseMoves: Readonly<Record<PurchaseState, readonly PurchaseState[]>> = {
  reserved: ["checked", "refused", "cancelled"],
  checked: ["awaiting_consent", "refused", "cancelled"],
  awaiting_consent: ["submitted", "refused", "cancelled"],
  submitted: ["queued", "sent", "pending_verification", "verified", "conflict"],
  queued: ["sent", "pending_verification", "verified", "conflict"],
  sent: ["pending_verification", "verified", "conflict"],
  pending_verification: ["verified", "not_charged", "conflict"],
  verified: [],
  refused: [],
  cancelled: [],
  not_charged: [],
  conflict: [],
};

export const canMoveProfile = (from: ProfileState, to: ProfileState) =>
  profileMoves[from].includes(to);
export const canMovePurchase = (from: PurchaseState, to: PurchaseState) =>
  purchaseMoves[from].includes(to);

/** Whether a new payment for the same entry must be refused. */
export function holdsReservation(state: PurchaseState): boolean {
  return state === "conflict" || state === "verified" || purchaseMoves[state].length > 0;
}

/** Whether a signature may have left the service, so that cancelling comes too late. */
export function mayHaveCharged(state: PurchaseState): boolean {
  return ![
    "reserved",
    "checked",
    "awaiting_consent",
    "refused",
    "cancelled",
    "not_charged",
  ].includes(state);
}
