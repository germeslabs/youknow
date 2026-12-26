import type { Result } from "../public/errors";
import type { ProfileKey } from "./profile";

/** The Wallet Secret is read only to sign. A balance or a policy needs the API key alone. */
export type SecretPurpose = "read_account" | "sign";

export type ApiKeySecret = { keyId: string; keySecret: string };
export type BuyerSecrets = ApiKeySecret & { walletSecret: string };

export type SecretsFor = { read_account: ApiKeySecret; sign: BuyerSecrets };

type Hex = `0x${string}`;

/**
 * The credentials of one profile in the store of the operating system. There is no fallback to a file or to memory, and
 * nothing lists or exports. The stores of the three systems are behind it and only keep named values.
 * Errors: `wallet_locked` when the owner can unlock it, `storage_unavailable` otherwise, `unbound` for an old generation.
 */
export type SecretStore = {
  /**
   * Saves a complete set next to the active one, without touching it, reads it back and compares every part. The store
   * numbers the generations, so a number never comes back, also not after an erase.
   */
  stage: (
    profile: Omit<ProfileKey, "generation">,
    secrets: BuyerSecrets,
  ) => Promise<Result<ProfileKey>>;
  /** Makes the staged set the active one, together with the address that the owner has chosen, in one step. */
  commit: (profile: ProfileKey, address: Hex) => Promise<Result<void>>;
  /** Opens the store again after a restart and checks that the active set is complete. */
  reopen: (profile: ProfileKey) => Promise<Result<void>>;
  /**
   * Lends the secrets to `use` and clears them afterwards. The result must not contain them. `read_account` also works for
   * a staged set, because the owner chooses the address from its accounts. `sign` never does.
   */
  withSecrets: <Purpose extends SecretPurpose, Value>(
    profile: ProfileKey,
    purpose: Purpose,
    use: (secrets: SecretsFor[Purpose]) => Promise<Value>,
  ) => Promise<Result<Value>>;
  /** Removes staged and active parts and checks that they are gone. `delete_pending` when a part is left. */
  erase: (profile: ProfileKey) => Promise<Result<void>>;
};
