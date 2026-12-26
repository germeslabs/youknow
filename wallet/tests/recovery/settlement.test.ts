import { expect, test } from "vitest";
import type { PaymentEvidence, Settlement } from "#/contracts/service";
import { settlePayment } from "#/wallet/storage";
import { deadlines, expiredUnused, hash, market, paid, payment } from "./support";

const waiting = (
  reason: Extract<Settlement, { state: "pending_verification" }>["reason"],
): Settlement => ({ state: "pending_verification", reason });
const conflict = (reason: Extract<Settlement, { state: "conflict" }>["reason"]): Settlement => ({
  state: "conflict",
  txHash: hash("aa"),
  reason,
});
const early = { ...expiredUnused.head, time: deadlines.validBefore - 1n };
const elsewhere = { state: "bought", txHash: hash("cc") } as const;
const transfer = {
  state: "transferred",
  txHash: hash("aa"),
  to: market,
  amount: 1_000_000n,
} as const;

const cases: [string, PaymentEvidence, Settlement][] = [
  [
    "unused one second before validBefore",
    { ...expiredUnused, head: early },
    waiting("authorization_still_valid"),
  ],
  [
    "unused at validBefore",
    expiredUnused,
    { state: "not_charged", txHash: undefined, reason: "authorization_expired" },
  ],
  [
    "unused at validBefore, not safe",
    { ...expiredUnused, isSafe: false },
    waiting("awaiting_safe_block"),
  ],
  [
    "bought with another payment while this one is valid",
    { ...expiredUnused, head: early, purchase: elsewhere },
    waiting("authorization_still_valid"),
  ],
  [
    "bought with another payment, this one expired",
    { ...expiredUnused, purchase: elsewhere },
    { state: "not_charged", txHash: undefined, reason: "bought_otherwise" },
  ],
  ["paid and bought in one transaction", paid, { state: "verified", txHash: hash("aa") }],
  [
    "paid and bought, not safe",
    { ...paid, isSafe: false },
    { state: "verified", txHash: hash("aa") },
  ],
  [
    "bought, the event is not found yet",
    { ...paid, purchase: { state: "bought_without_event" } },
    waiting("awaiting_events"),
  ],
  [
    "used, the event is not found yet",
    { ...expiredUnused, authorization: { state: "used_without_event" } },
    waiting("awaiting_events"),
  ],
  [
    "money reached the market outside its functions",
    { ...paid, isAccounted: false, purchase: { state: "not_bought" } },
    conflict("payment_not_accounted"),
  ],
  [
    "the same, not safe",
    { ...paid, isAccounted: false, purchase: { state: "not_bought" }, isSafe: false },
    waiting("awaiting_safe_block"),
  ],
  [
    "money outside the functions, and a purchase from another payment",
    { ...paid, isAccounted: false, purchase: elsewhere },
    conflict("payment_not_accounted"),
  ],
  [
    "the market used the payment for another entry",
    { ...paid, purchase: { state: "not_bought" } },
    conflict("no_matching_purchase"),
  ],
  [
    "the purchase is in another transaction",
    { ...paid, purchase: elsewhere },
    conflict("no_matching_purchase"),
  ],
  [
    "another forecast has the id",
    { ...paid, recorded: { seller: payment.seller, commitHash: hash("c1") } },
    conflict("another_forecast"),
  ],
  [
    "a forecast of another seller has the id",
    { ...paid, recorded: { seller: `0x${"5f".repeat(20)}`, commitHash: payment.commitHash } },
    conflict("another_forecast"),
  ],
  [
    "no forecast has the id, not safe",
    { ...paid, recorded: undefined, isSafe: false },
    waiting("awaiting_safe_block"),
  ],
  [
    "another receiver",
    { ...paid, authorization: { ...transfer, to: `0x${"0e".repeat(20)}` } },
    conflict("unexpected_transfer"),
  ],
  [
    "another amount",
    { ...paid, authorization: { ...transfer, amount: 999_999n } },
    conflict("unexpected_transfer"),
  ],
  [
    "the organizer returned the money",
    { ...paid, purchase: { state: "not_bought" }, returnedIn: hash("dd") },
    { state: "not_charged", txHash: hash("dd"), reason: "payment_returned" },
  ],
  [
    "the return is not safe",
    { ...paid, purchase: { state: "not_bought" }, returnedIn: hash("dd"), isSafe: false },
    waiting("awaiting_safe_block"),
  ],
  [
    "the buyer cancelled the authorization",
    { ...expiredUnused, authorization: { state: "cancelled", txHash: hash("aa") } },
    { state: "not_charged", txHash: hash("aa"), reason: "authorization_cancelled" },
  ],
];

test.each(cases)("%s", (_, evidence, expected) => {
  expect(settlePayment(payment, evidence)).toEqual(expected);
});
