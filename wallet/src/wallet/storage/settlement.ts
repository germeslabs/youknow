import type { Operation, PaymentEvidence, Settlement } from "#/contracts/service";

type Hex = `0x${string}`;

const waitFor = (
  reason: Extract<Settlement, { state: "pending_verification" }>["reason"],
): Settlement => ({ state: "pending_verification", reason });

/**
 * Decides from the chain alone what became of a payment. The balance of the wallet is no input: it also changes for other
 * reasons. A transfer counts only when it belongs to the nonce of this payment.
 *
 * `not_charged` allows a new payment and `conflict` calls a person, and both are final, so they need a safe block.
 * `verified` does not: it keeps the reservation, so a reorganization cannot lead to a second payment.
 */
export function settlePayment(
  payment: NonNullable<Operation["payment"]>,
  evidence: PaymentEvidence,
): Settlement {
  const whenSafe = (settlement: Settlement) =>
    evidence.isSafe ? settlement : waitFor("awaiting_safe_block");
  const { authorization, purchase, recorded, returnedIn } = evidence;

  if (returnedIn !== undefined) {
    return whenSafe({ state: "not_charged", txHash: returnedIn, reason: "payment_returned" });
  }
  switch (authorization.state) {
    case "unused":
      if (evidence.head.time < payment.deadlines.validBefore) {
        return waitFor("authorization_still_valid");
      }
      return whenSafe({
        state: "not_charged",
        txHash: undefined,
        reason: purchase.state === "not_bought" ? "authorization_expired" : "bought_otherwise",
      });
    case "used_without_event":
      return waitFor("awaiting_events");
    case "cancelled":
      return whenSafe({
        state: "not_charged",
        txHash: authorization.txHash,
        reason: "authorization_cancelled",
      });
    case "transferred": {
      const { txHash, to, amount } = authorization;
      if (!isSameHex(to, evidence.entry.market) || amount !== payment.value) {
        return whenSafe({ state: "conflict", txHash, reason: "unexpected_transfer" });
      }
      if (!evidence.isAccounted) {
        return whenSafe({ state: "conflict", txHash, reason: "payment_not_accounted" });
      }
      if (purchase.state === "bought_without_event") return waitFor("awaiting_events");
      if (purchase.state !== "bought" || !isSameHex(purchase.txHash, txHash)) {
        return whenSafe({ state: "conflict", txHash, reason: "no_matching_purchase" });
      }
      const isSameForecast =
        recorded !== undefined &&
        isSameHex(recorded.seller, payment.seller) &&
        isSameHex(recorded.commitHash, payment.commitHash);
      return isSameForecast
        ? { state: "verified", txHash }
        : whenSafe({ state: "conflict", txHash, reason: "another_forecast" });
    }
  }
}

export const isSameHex = (one: Hex, other: Hex) => one.toLowerCase() === other.toLowerCase();
