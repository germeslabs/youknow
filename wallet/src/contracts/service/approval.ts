import type { Reference } from "../public/values";
import type { CheckedOrder } from "./order-validator";
import type { BoundCaller } from "./profile";

type Hex = `0x${string}`;

declare const checked: unique symbol;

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

/**
 * One question to the owner. To sign, the service makes the whole request again after it has checked the order, the policy
 * and the time once more. The host compares every field with the approved one, so there is no approval to pass around.
 */
export type ApprovalRequest<Kind extends Action["kind"] = Action["kind"]> = {
  /** 32 hexadecimal digits, made by the service. Knowing it gives no rights. */
  requestId: string;
  caller: BoundCaller;
  policyRevision: string;
  /** Unix seconds, the last one in which it may be signed. */
  deadline: bigint;
  action: Actions[Kind];
};

/** What makes an open question or an unused approval void. */
export type ApprovalScope =
  | { scope: "request"; requestId: string }
  | { scope: "connection"; connectionId: string }
  | { scope: "profile"; profileId: string }
  | { scope: "all" };
