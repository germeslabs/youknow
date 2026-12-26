import type { Result } from "../public/errors";
import type { Reference } from "../public/values";
import type { CheckedOrder } from "./order-validator";
import type { BoundCaller } from "./profile";

type Hex = `0x${string}`;

declare const checked: unique symbol;
declare const approved: unique symbol;

/** The six lines of `openForecastMessage`, built by the service itself and equal to those of the market. */
export type CheckedOpening = {
  readonly [checked]: true;
  readonly entry: Readonly<Reference>;
  readonly buyer: Hex;
  readonly message: string;
  readonly expiresAt: bigint;
};

type Actions = {
  pay: { kind: "pay"; order: CheckedOrder };
  /** Free, but the forecast becomes visible to the named agent. */
  open: { kind: "open"; opening: CheckedOpening };
};
export type Action = Actions[keyof Actions];

export type ApprovalRequest<Kind extends Action["kind"] = Action["kind"]> = {
  /** Made by the service. */
  requestId: string;
  caller: BoundCaller;
  policyRevision: string;
  /** Unix seconds. */
  deadline: bigint;
  action: Actions[Kind];
};

/** One decision of the owner about exactly this request. */
export type Approval<Kind extends Action["kind"] = Action["kind"]> = {
  readonly [approved]: true;
  readonly requestId: string;
  readonly action: Actions[Kind];
  readonly caller: BoundCaller;
  readonly policyRevision: string;
  readonly deadline: bigint;
};

export type ApprovalService = {
  /** Shows the native window and waits for the owner. `consent_declined`, `consent_expired`, `cancelled`. */
  ask: <Kind extends Action["kind"]>(
    request: ApprovalRequest<Kind>,
    signal: AbortSignal,
  ) => Promise<Result<Approval<Kind>>>;
  /** Uses the approval up. Works once, before the deadline, and while the generation and the policy are the same. */
  consume: (
    approval: Approval,
    now: { time: bigint; caller: BoundCaller; policyRevision: string },
  ) => Result<void>;
  /** After a lock, a disconnect or a change of the profile or the policy. */
  invalidate: (profileId: string) => void;
};
