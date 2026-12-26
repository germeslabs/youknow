import type { Result } from "../public/errors";
import type { ApprovalRequest } from "./approval";
import type { ProfileKey } from "./profile";

type Hex = `0x${string}`;

export type Account = { address: Hex; name: string | undefined };

/**
 * Coinbase CDP as a private child process. It has no method for a raw hash, a transaction, an export or a change of
 * rules, and it signs only what the owner has approved.
 */
export type WalletProvider = {
  /** All pages. The owner chooses, also when names are equal. */
  listAccounts: (profile: ProfileKey, signal: AbortSignal) => Promise<Result<readonly Account[]>>;
  getAccount: (profile: ProfileKey, address: Hex, signal: AbortSignal) => Promise<Result<Account>>;
  usdcBalance: (profile: ProfileKey, address: Hex, signal: AbortSignal) => Promise<Result<bigint>>;
  /** As Coinbase returns them. `PolicyVerifier` parses them. */
  readPolicies: (
    profile: ProfileKey,
    address: Hex,
    signal: AbortSignal,
  ) => Promise<Result<unknown>>;
  /**
   * The request made again after the last checks, see `ApprovalRequest`. The signature lives in memory only and is never
   * logged, stored or sent to the agent.
   */
  signPayment: (request: ApprovalRequest<"pay">, signal: AbortSignal) => Promise<Result<Hex>>;
  signOpening: (request: ApprovalRequest<"open">, signal: AbortSignal) => Promise<Result<Hex>>;
};
