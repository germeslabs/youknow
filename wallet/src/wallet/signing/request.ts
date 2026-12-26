import { randomBytes } from "node:crypto";
import { formatReference } from "#/contracts/public";
import type { ApprovalRequest, CheckedOrder } from "#/contracts/service";
import type { ApprovalPayload } from "#/ipc/host";

export const createRequestId = () => randomBytes(16).toString("hex");

/** The last second in which a signature is still of use: the market has to get it, and USDC to accept it. */
export function paymentDeadline({ deadlines }: CheckedOrder): bigint {
  const { submitBefore, validBefore } = deadlines;
  return submitBefore < validBefore ? submitBefore : validBefore - 1n;
}

/**
 * The request as it goes to the native host, for the question and once more for the signature. There is no ready text or
 * typed data in it: the host builds both the window and the signed data from these fields, so they cannot differ. Throws
 * without a proven client, whom the window could not name.
 */
export function toApprovalPayload(request: ApprovalRequest): ApprovalPayload {
  const { requestId, caller, policyRevision, deadline, action } = request;
  const { connectionId, client, profile } = caller;
  if (client === null) throw new Error("The client is not proven");
  const { installationId, profileId, generation } = profile;
  return {
    requestId,
    caller: { connectionId, client, profile: { installationId, profileId, generation } },
    policyRevision,
    deadline: Number(deadline),
    action: describe(action),
  };
}

function describe(action: ApprovalRequest["action"]): ApprovalPayload["action"] {
  if (action.kind === "open") {
    const { entry, buyer, expiresAt } = action.opening;
    return {
      kind: "open",
      entry: formatReference(entry),
      buyer: buyer.toLowerCase(),
      expiresAt: String(expiresAt),
    };
  }
  const { order } = action;
  const { from, to, value, validBefore, nonce } = order.authorization;
  return {
    kind: "pay",
    orderId: order.orderId,
    entry: formatReference(order.entry),
    roundId: String(order.roundId),
    seller: order.seller,
    commitHash: order.commitHash,
    usdc: order.usdc,
    authorization: {
      from,
      to,
      value: String(value),
      validAfter: "0",
      validBefore: String(validBefore),
      nonce,
    },
  };
}
