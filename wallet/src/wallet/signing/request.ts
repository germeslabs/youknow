import { randomBytes } from "node:crypto";
import { formatReference } from "#/contracts/public";
import type { CheckedOpening, CheckedOrder } from "#/contracts/service";
import type { OpenAction, PayAction } from "./host";

export const createRequestId = () => randomBytes(16).toString("hex");

export const toPayAction = (order: CheckedOrder): PayAction => {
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
};

export const toOpenAction = ({ entry, buyer, expiresAt }: CheckedOpening): OpenAction => ({
  kind: "open",
  entry: formatReference(entry),
  buyer: toLower(buyer),
  expiresAt: String(expiresAt),
});

/** The last second in which a signature is still of use: the market has to get it, and USDC to accept it. */
export function paymentDeadline({ deadlines }: CheckedOrder): bigint {
  const { submitBefore, validBefore } = deadlines;
  return submitBefore < validBefore ? submitBefore : validBefore - 1n;
}

const toLower = (address: string) => address.toLowerCase() as `0x${string}`;
