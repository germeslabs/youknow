export type Hex = `0x${string}`;

type Shared = {
  id: string;
  chainId: number;
  market: Hex;
  roundId: bigint;
  /** The seller or the buyer: whoever signed. */
  from: Hex;
  validAfter: bigint;
  /** USDC refuses the authorization from this second on. */
  validBefore: bigint;
  nonce: Hex;
};

/** What a signed payment pays for. */
export type Order =
  | { kind: "commit"; commitHash: Hex; price: bigint; collateral: bigint }
  /** The seller, the hash, the price and the round are what the buyer has agreed to. */
  | { kind: "buy"; entryId: bigint; price: bigint; commitHash: Hex | null; seller: Hex | null };

export type PaymentState = "queued" | "sent" | "done" | "failed";

/** A payment without its signature, which only the call to the contract needs. */
export type Payment = Shared & { order: Order; state: PaymentState; reason: string | null };

export type QueuedPayment = Payment & {
  /** Never write it to the log. */
  signature: Hex;
  /** How many of its transactions were mined and reverted, not counting attempts with another fee. */
  reverts: number;
};

/** Seconds since 1970, by the clock of the chain. */
export type Round = { start: bigint; assetCount: number };

/** An entry as the contract has it now. */
export type Entry = { roundId: bigint; seller: Hex; price: bigint; commitHash: Hex };

const MAX_REVERTS = 3;

/** Why a payment must not be sent, or nothing. A payment that can no longer arrive in time is not decided here. */
export function reasonToRefuse(
  payment: QueuedPayment,
  round: Round,
  forecast: { probs: readonly number[]; matches: boolean } | undefined,
): string | undefined {
  if (payment.reverts >= MAX_REVERTS) return "reverted";
  if (payment.validBefore > round.start) return "valid_too_long";
  if (payment.order.kind === "buy") return undefined;
  // Such an entry could be sold and never revealed, and the seller would lose the collateral.
  if (!forecast) return "no_forecast";
  if (!forecast.matches) return "forecast_mismatch";
  if (forecast.probs.length !== round.assetCount) return "wrong_forecast_length";
  return undefined;
}

const PREFIX = "pay:";

/** After a chain reorganization the same id can belong to another entry, which the buyer has not agreed to. */
export function isAgreedEntry({ roundId, order }: Payment, entry: Entry): boolean {
  if (order.kind !== "buy") return true;
  return (
    entry.roundId === roundId &&
    entry.price === order.price &&
    entry.seller === order.seller &&
    entry.commitHash === order.commitHash
  );
}

/** The same for every transaction of a payment, so that the queue never sends one that has succeeded again. */
export const actionKeyOf = (paymentId: string) => `${PREFIX}${paymentId}`;

/** Nothing for the other actions of the relayer. */
export const paymentIdOf = (actionKey: string) =>
  actionKey.startsWith(PREFIX) ? actionKey.slice(PREFIX.length) : undefined;
