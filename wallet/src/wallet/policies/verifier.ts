import { createHash } from "node:crypto";
import type { Deployments } from "@youknow/shared";
import { type ErrorCode, ok, refuse, type Result } from "#/contracts/public";
import { BASE_SEPOLIA } from "#/security/network";
import type { PolicyScope, PolicyVerifier, WalletProvider } from "#/contracts/service";
import { judgePolicies, type Pinned, toText, type UnverifiedReason } from "./judge";

type Hex = `0x${string}`;

/** The largest payment that a rule of Coinbase may allow, 5 USDC. Not a daily budget: Coinbase has none for this. */
export const MAX_RULE_VALUE = 5_000_000n;

/**
 * New payments go to the current market only. Forecasts of the older ones on the same chain can still be opened. Nothing is
 * pinned when the current market is on another chain than the first release supports.
 */
export function pinMarkets({ current, all }: Deployments): Pinned | undefined {
  if (current?.chainId !== BASE_SEPOLIA) return undefined;
  const { chainId, usdc, market } = current;
  return {
    chainId,
    usdc,
    payments: [market],
    openings: all.filter((item) => item.chainId === chainId).map((item) => item.market),
    maxValue: MAX_RULE_VALUE,
  };
}

/** The owner or a retry can help with these. After any other refusal of the provider the rules are simply not proven. */
const passedOn: readonly ErrorCode[] = [
  "wallet_not_configured",
  "wallet_disabled",
  "wallet_locked",
  "storage_unavailable",
  "rate_limited",
  "provider_unavailable",
  "cancelled",
];

/** Reads everything again on every call and remembers nothing. */
export function createPolicyVerifier({
  provider,
  pinned,
  onUnverified,
}: {
  provider: Pick<WalletProvider, "readPolicies">;
  pinned: Pinned;
  /** For the window and the diagnostics of the service. The agent gets only the code. */
  onUnverified?: (reason: UnverifiedReason) => void;
}): PolicyVerifier {
  return {
    resolve: async (profile, address, signal) => {
      const answer = await provider.readPolicies(profile, address, signal);
      if (signal.aborted) return refuse("cancelled");
      if (!answer.ok) {
        const { code, retryAfterSeconds } = answer.error;
        return passedOn.includes(code)
          ? refuse(code, retryAfterSeconds)
          : refuse("policy_unverified");
      }
      const judgement = judgePolicies(answer.value, address, pinned);
      if (judgement.verdict === "denied") return refuse("policy_denied");
      if (judgement.verdict === "unverified") {
        onUnverified?.(judgement.reason);
        return refuse("policy_unverified");
      }
      const { payments, openings, policies } = judgement;
      const buyer = address.toLowerCase() as Hex;
      return ok<PolicyScope>({
        profile: { ...profile },
        address: buyer,
        chainId: pinned.chainId,
        // The pinned values belong to it: an update of the wallet that retires a market must end earlier consents too.
        revision: createHash("sha256").update(toText({ buyer, policies, pinned })).digest("hex"),
        payments,
        openings,
      });
    },
  };
}

/** What is about to be signed. */
export type PolicyQuestion = { address: Hex; chainId: number; market: Hex } & (
  | { kind: "pay"; value: bigint }
  | { kind: "open" }
);

/** `policy_unverified` when the scope is about another wallet or chain, `policy_denied` when it does not allow this. */
export function checkScope(scope: PolicyScope, question: PolicyQuestion): Result<void> {
  if (scope.address !== question.address.toLowerCase() || scope.chainId !== question.chainId)
    return refuse("policy_unverified");
  const market = question.market.toLowerCase() as Hex;
  const isAllowed =
    question.kind === "open"
      ? scope.openings.markets.includes(market)
      : scope.payments.markets.includes(market) &&
        question.value > 0n &&
        question.value <= scope.payments.maxValue;
  return isAllowed ? ok(undefined) : refuse("policy_denied");
}

/**
 * The last look before a signature. Reads the rules again and refuses with `policy_unverified` when anything differs from
 * what the owner has agreed to, also when the new rules would still allow it.
 */
export async function confirmScope(
  verifier: PolicyVerifier,
  agreed: PolicyScope,
  question: PolicyQuestion,
  signal: AbortSignal,
): Promise<Result<PolicyScope>> {
  const fresh = await verifier.resolve(agreed.profile, agreed.address, signal);
  if (!fresh.ok) return fresh;
  if (fresh.value.revision !== agreed.revision) return refuse("policy_unverified");
  const checked = checkScope(fresh.value, question);
  return checked.ok ? fresh : checked;
}

/**
 * What a failed signature says about the rules, from the `errorType` of Coinbase alone: its text never goes further. Only
 * `policy_violation` proves that a rule has refused. `undefined` for everything else, such as an expired request.
 */
export function refusalOfSigning(
  errorType: unknown,
): "policy_denied" | "policy_unverified" | undefined {
  if (errorType === "policy_violation") return "policy_denied";
  // The key may not do what this wallet needs, so nothing is known about its rules.
  if (errorType === "forbidden" || errorType === "unauthorized") return "policy_unverified";
  return undefined;
}
