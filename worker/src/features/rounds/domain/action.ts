import { type Deployment, type RoundTemplate, youKnowMarketAbis } from "@youknow/shared";
import { encodeFunctionData, keccak256, multicall3Abi } from "viem";
import { MULTICALL } from "#/platform/chain/read-rounds";

type Hex = `0x${string}`;

/** One transaction for the queue. The composition passes it on. */
export type RoundAction = {
  key: string;
  call: { to: Hex; data: Hex; value: bigint };
  doneErrors: readonly string[];
  urgent: boolean;
  /** A contract refused the call before anything was sent. */
  onRejected?: (rejection: { reason: string }) => void;
};

export const openKey = ({ market }: Deployment, start: bigint, duration: number) =>
  `open:${market}:${start}:${duration}`;

export const settleKey = ({ market }: Deployment, roundId: bigint) => `settle:${market}:${roundId}`;

export const revealKey = ({ market }: Deployment, entryId: bigint) => `reveal:${market}:${entryId}`;

export const voidKey = ({ market }: Deployment, roundId: bigint) => `void:${market}:${roundId}`;

/** Whether the action pays somebody: `refund` or `payOut`. */
export const isClaimKey = (key: string) => key.startsWith("refund:") || key.startsWith("payout:");

export function openRound(
  deployment: Deployment,
  start: bigint,
  template: RoundTemplate,
): RoundAction {
  const { duration, assets, benchmark, revealWindow, voidDelay } = template;
  const data = encodeFunctionData({
    abi: youKnowMarketAbis[deployment.abi],
    functionName: "openRound",
    args: [start, BigInt(duration), assets, benchmark, BigInt(revealWindow), BigInt(voidDelay)],
  });
  return {
    key: openKey(deployment, start, duration),
    call: { to: deployment.market, data, value: 0n },
    // The contract accepts a second round with the same start, so no error means "already open".
    doneErrors: [],
    urgent: false,
  };
}

export function settleRound(
  deployment: Deployment,
  roundId: bigint,
  prices: { start: Hex[]; end: Hex[]; fee: bigint },
): RoundAction {
  const data = encodeFunctionData({
    abi: youKnowMarketAbis[deployment.abi],
    functionName: "settleRound",
    args: [roundId, prices.start, prices.end],
  });
  return {
    key: settleKey(deployment, roundId),
    call: { to: deployment.market, data, value: prices.fee },
    doneErrors: ["RoundNotOpen"],
    urgent: true,
  };
}

/** Sent only after the round is settled at the block where the call is simulated: the call holds the forecast. */
export function revealForecast(
  deployment: Deployment,
  entryId: bigint,
  { probs, salt }: { probs: readonly number[]; salt: Hex },
): RoundAction {
  const data = encodeFunctionData({
    abi: youKnowMarketAbis[deployment.abi],
    functionName: "revealForecast",
    args: [entryId, probs, salt],
  });
  return {
    key: revealKey(deployment, entryId),
    call: { to: deployment.market, data, value: 0n },
    doneErrors: ["AlreadyScored"],
    urgent: true,
  };
}

/** Pays the buyer, whoever sends it. */
export function refund(deployment: Deployment, entryId: bigint, buyer: Hex): RoundAction {
  const data = encodeFunctionData({
    abi: youKnowMarketAbis[deployment.abi],
    functionName: "claimRefundFor",
    args: [entryId, buyer],
  });
  return {
    key: `refund:${deployment.market}:${entryId}:${buyer}`,
    call: { to: deployment.market, data, value: 0n },
    doneErrors: ["RefundAlreadyClaimed"],
    urgent: false,
  };
}

/** Pays the seller, whoever sends it. */
export function payOut(deployment: Deployment, entryId: bigint): RoundAction {
  const data = encodeFunctionData({
    abi: youKnowMarketAbis[deployment.abi],
    functionName: "claimPayoutFor",
    args: [entryId],
  });
  return {
    key: `payout:${deployment.market}:${entryId}`,
    call: { to: deployment.market, data, value: 0n },
    doneErrors: ["PayoutAlreadyClaimed"],
    urgent: false,
  };
}

/**
 * Several refunds and payouts of one market in one transaction. All of them are paid or none: when the contract refuses
 * one, the whole transaction is refused, and whoever chose them has to send them one by one.
 */
export function payTogether({ market }: Deployment, claims: readonly RoundAction[]): RoundAction {
  const data = encodeFunctionData({
    abi: multicall3Abi,
    functionName: "aggregate3",
    args: [
      claims.map(({ call }) => ({ target: call.to, allowFailure: false, callData: call.data })),
    ],
  });
  return {
    // The same claims have the same key, also after a restart.
    key: `claims:${market}:${claims.length}:${keccak256(data)}`,
    call: { to: MULTICALL, data, value: 0n },
    // A refusal does not say which claim was paid already.
    doneErrors: [],
    urgent: false,
  };
}

export function markUnrevealed(deployment: Deployment, entryId: bigint): RoundAction {
  const data = encodeFunctionData({
    abi: youKnowMarketAbis[deployment.abi],
    functionName: "markUnrevealed",
    args: [entryId],
  });
  return {
    key: `mark:${deployment.market}:${entryId}`,
    call: { to: deployment.market, data, value: 0n },
    doneErrors: ["AlreadyScored"],
    urgent: false,
  };
}

export function voidRound(deployment: Deployment, roundId: bigint): RoundAction {
  const data = encodeFunctionData({
    abi: youKnowMarketAbis[deployment.abi],
    functionName: "voidRound",
    args: [roundId],
  });
  return {
    key: voidKey(deployment, roundId),
    call: { to: deployment.market, data, value: 0n },
    doneErrors: ["RoundNotOpen"],
    urgent: false,
  };
}
