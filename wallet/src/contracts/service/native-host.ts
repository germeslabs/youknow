import type { Result } from "../public/errors";
import type { ApprovalRequest, ApprovalScope } from "./approval";
import type { Readiness } from "./platform-guard";
import type { ProfileKey } from "./profile";

type Hex = `0x${string}`;

/**
 * Native work for the service. Credentials exist only in the host and in the CLI that it starts: nothing here can return
 * one, and there is no method that could. Errors of the store are `wallet_locked` when the owner can unlock it,
 * `storage_unavailable` otherwise, and `unbound` for an old generation.
 */
export type NativeHost = {
  /** The whole state for the page. The host and the page check it strictly. */
  publishView: (view: Record<string, unknown>) => Promise<Result<void>>;
  showWindow: (view: "setup" | "settings") => Promise<Result<void>>;
  readiness: (connectionId: string) => Promise<Result<Readiness>>;
  credentialState: (profileId: string) => Promise<Result<CredentialState>>;
  /** Opens the file picker. The set is kept next to the active one, under a new generation. */
  importCredentials: (profileId: string) => Promise<Result<ProfileKey>>;
  /** Makes the staged set the active one, together with the address that the owner has chosen. */
  commitCredentials: (profile: ProfileKey, address: Hex) => Promise<Result<void>>;
  /** `delete_pending` when a part is left. */
  eraseCredentials: (profile: ProfileKey) => Promise<Result<void>>;
  /** Takes our entry for this profile out of Codex and Claude Code. `ok` also when there is none. */
  removeBindings: (profileId: string) => Promise<Result<void>>;
  /**
   * The host shows the values of this very request, verifies the owner and keeps it. An abort withdraws it.
   * `consent_declined`, `consent_expired`, `cancelled`. `expiresAt` can be earlier than the deadline.
   */
  requestApproval: (
    request: ApprovalRequest,
    signal: AbortSignal,
  ) => Promise<Result<{ expiresAt: bigint }>>;
  /** Also stops a signing process that has already started. */
  withdrawApprovals: (scope: ApprovalScope) => Promise<Result<void>>;
  openCdp: OpenCdp;
};

export type CredentialState = {
  active: { profile: ProfileKey; address: Hex } | undefined;
  /** Its accounts can be read, so that the owner can choose. It can never sign. */
  staged: ProfileKey | undefined;
  /**
   * The store works, but a part of the active set is missing or damaged. Nothing can be read or signed with it. A new import
   * replaces it, and it can be deleted.
   */
  isDamaged?: boolean;
  /** Parts of another import could not be deleted. Nothing uses them, and every call of `credentialState` tries again. */
  hasLeftovers?: boolean;
};

/**
 * Starts the pinned Coinbase CLI for one purpose. For `sign` the request must equal the approved one: the
 * host uses the approval up, builds the only signing call itself and lets through just that one. A changed order is
 * `order_mismatch`, a repeat or anything else that changed is `cancelled`.
 */
export type OpenCdp = (
  purpose:
    | { kind: "read_account"; profile: ProfileKey }
    | { kind: "sign"; request: ApprovalRequest },
) => Promise<Result<CdpConnection>>;

/**
 * JSON-RPC messages of MCP, already parsed. The MCP client is ours, the process and its pipes are the host's. The CLI
 * never speaks first. `provider_unavailable` when it has ended, is silent or answers wrongly: the connection is closed then.
 */
export type CdpConnection = {
  /** Undefined for the answer to a notification. */
  exchange: (
    message: Record<string, unknown>,
  ) => Promise<Result<Record<string, unknown> | undefined>>;
  close: () => void;
};
