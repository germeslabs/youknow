import type { Result } from "../public/errors";
import type { ProfileKey } from "./profile";

/** The Wallet Secret is read only to sign. A balance or a policy needs the API key alone. */
export type SecretPurpose = "read_account" | "sign";

export type ApiKeySecret = { keyId: string; keySecret: string };
export type BuyerSecrets = ApiKeySecret & { walletSecret: string };

export type SecretsFor = { read_account: ApiKeySecret; sign: BuyerSecrets };

/**
 * The credential store of the operating system. There is no fallback to a file or to memory, and nothing lists or exports.
 * Errors: `wallet_locked` when the owner can unlock it, `storage_unavailable` otherwise.
 */
export type SecretStore = {
  /** Saves a complete set next to the active one, without touching it. */
  stage: (profile: ProfileKey, secrets: BuyerSecrets) => Promise<Result<void>>;
  /** Reads the staged set back and compares every part. */
  verify: (profile: ProfileKey) => Promise<Result<void>>;
  /** Makes the staged set the active one, in one step. */
  commit: (profile: ProfileKey) => Promise<Result<void>>;
  /** Opens the store again after a restart and checks that the active set is complete. */
  reopen: (profile: ProfileKey) => Promise<Result<void>>;
  /** Lends the secrets to `use` and clears them afterwards. The result must not contain them. */
  withSecrets: <Purpose extends SecretPurpose, Value>(
    profile: ProfileKey,
    purpose: Purpose,
    use: (secrets: SecretsFor[Purpose]) => Promise<Value>,
  ) => Promise<Result<Value>>;
  /** Removes staged and active parts and checks that they are gone. `delete_pending` when a part is left. */
  erase: (profile: ProfileKey) => Promise<Result<void>>;
};
