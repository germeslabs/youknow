import { ok, refuse, type Result, type ToolOutput } from "#/contracts/public";
import type { ChainReader, PolicyScope, Profile, ProfileKey } from "#/contracts/service";
import { CHAIN_ID } from "./network";
import type { AccountReader } from "./provider";

type Hex = `0x${string}`;
type Sources = {
  accounts: Pick<AccountReader, "getAccount" | "usdcBalance">;
  chain: Pick<ChainReader, "head" | "hasCode">;
};

export type BuyerCheck =
  | { status: "confirmed"; address: Hex }
  /** The project of this API key has no such account. Another account is never offered instead. */
  | { status: "missing" }
  /** A smart account, or an ordinary one that delegates to a contract. */
  | { status: "has_code" };

/**
 * Whether this exact address can be the buyer: Coinbase has it in the project, and our own node sees Base Sepolia and an
 * address without code. Run it for the owner's choice and again on every later use. It takes an address, never a name
 * or "the first one", also when the project has a single account.
 */
export async function checkBuyer(
  { accounts, chain }: Sources,
  profile: ProfileKey,
  address: Hex,
  signal: AbortSignal,
): Promise<Result<BuyerCheck>> {
  const wanted = address.toLowerCase() as Hex;
  const account = await accounts.getAccount(profile, wanted, signal);
  if (!account.ok) return account.error.code === "not_found" ? ok({ status: "missing" }) : account;
  if (account.value.address.toLowerCase() !== wanted) return refuse("provider_unavailable");

  const head = await chain.head();
  if (!head.ok) return head;
  if (head.value.chainId !== CHAIN_ID) return refuse("chain_unavailable");
  const hasCode = await chain.hasCode(wanted);
  if (!hasCode.ok) return hasCode;
  return ok(hasCode.value ? { status: "has_code" } : { status: "confirmed", address: wanted });
}

/**
 * The answer of `get_wallet`. The three checks are separate, because one proves nothing about the others, and a balance
 * that could not be read is null, not zero.
 */
export async function describeWallet(
  sources: Sources,
  {
    profile,
    policy,
    isSignatureVerified,
    isIsolated,
  }: {
    profile: Profile;
    /** What `PolicyVerifier` has just proven, or undefined. */
    policy: PolicyScope | undefined;
    isSignatureVerified: boolean;
    /** `PlatformGuard.readiness` is `wallet`. */
    isIsolated: boolean;
  },
  signal: AbortSignal,
): Promise<ToolOutput<"get_wallet">> {
  const nothing = {
    state: profile.state,
    chainId: CHAIN_ID,
    address: profile.address ?? null,
    balance: null,
    canBuy: false,
    maxPrice: null,
    markets: [],
    checks: { address: false, policy: false, signature: false },
  };
  const { address, key } = profile;
  // A wallet that the owner has switched off is not asked about, and its credentials may be half deleted.
  const isReadable = !["unconfigured", "importing", "disabled", "delete_pending"].includes(
    profile.state,
  );
  if (address === undefined || profile.chainId !== CHAIN_ID || !isReadable) return nothing;

  const [buyer, balance] = await Promise.all([
    checkBuyer(sources, key, address, signal),
    sources.accounts.usdcBalance(key, address, signal),
  ]);
  const checks = {
    address: buyer.ok && buyer.value.status === "confirmed",
    policy: policy !== undefined && isPolicyOf(policy, profile, address),
    signature: isSignatureVerified,
  };
  const isLost = buyer.ok && buyer.value.status !== "confirmed";
  const state = isLost ? "blocked" : profile.state;
  const scope = checks.policy ? policy : undefined;
  const maxPrice = scope && smaller(profile.maxPrice, scope.payments.maxValue);
  const markets = scope ? [...scope.payments.markets] : [];
  return {
    state,
    chainId: CHAIN_ID,
    address,
    balance: balance.ok ? String(balance.value) : null,
    canBuy:
      state === "ready" &&
      isIsolated &&
      checks.address &&
      checks.policy &&
      checks.signature &&
      markets.length > 0 &&
      maxPrice !== undefined &&
      maxPrice > 0n &&
      balance.ok &&
      balance.value > 0n,
    maxPrice: maxPrice === undefined ? null : String(maxPrice),
    markets,
    checks,
  };
}

/** A scope of an older generation or of another address proves nothing about this one. */
const isPolicyOf = (scope: PolicyScope, { key }: Profile, address: Hex) =>
  scope.chainId === CHAIN_ID &&
  scope.address.toLowerCase() === address.toLowerCase() &&
  scope.profile.installationId === key.installationId &&
  scope.profile.profileId === key.profileId &&
  scope.profile.generation === key.generation;

const smaller = (one: bigint, other: bigint) => (one < other ? one : other);
