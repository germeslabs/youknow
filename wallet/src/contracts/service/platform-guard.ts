import type { Result } from "../public/errors";
import type { BoundCaller, ProfileKey } from "./profile";

/** What the operating system says about the other end of a connection. A process cannot state it about itself. */
export type PeerEvidence = { processId: number; userId: string; executable: string | undefined };

/** Anything not proven for this very environment is `reads_only`. */
export type Readiness =
  | { mode: "wallet" }
  | { mode: "reads_only"; reason: "unsupported_mode" | "unproven_isolation" };

export type PlatformGuard = {
  /** `unbound` for an unknown process. A known path, user or profile id alone is not enough. */
  verifyPeer: (peer: PeerEvidence, profile: ProfileKey) => Promise<Result<BoundCaller>>;
  readiness: (caller: BoundCaller) => Promise<Readiness>;
  /**
   * Asks the system to verify the owner now, for one request. An unlocked session or an earlier answer does not count.
   * `consent_declined`, `consent_expired`, or `isolation_unverified` when this computer cannot do it.
   */
  verifyOwner: (requestId: string, signal: AbortSignal) => Promise<Result<OwnerPresence>>;
};

/** Good for one request and until `expiresAt`, in Unix seconds. */
export type OwnerPresence = { requestId: string; expiresAt: bigint };
