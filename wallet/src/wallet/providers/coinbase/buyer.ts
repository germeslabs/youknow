import { ok, refuse, type Result } from "#/contracts/public";
import type { ChainReader, ProfileKey } from "#/contracts/service";
import { CHAIN_ID } from "./network";
import type { AccountReader } from "./provider";

type Hex = `0x${string}`;
type Sources = {
  accounts: Pick<AccountReader, "getAccount">;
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
