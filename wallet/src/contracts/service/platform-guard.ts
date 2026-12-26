/** Anything not proven for this very environment is `reads_only`. */
export type Readiness =
  | { mode: "wallet" }
  | { mode: "reads_only"; reason: "unsupported_mode" | "unproven_isolation" };

/**
 * `PlatformGuard` is native code: it asks the system who the process at the other end is, and whether the owner is there.
 * The service gets only its decisions, through `NativeHost`. A caller is known by its verified process, never by a path,
 * a user or a profile id that it names itself.
 */
export type VerifiedPeer = { connectionId: string; client: "codex" | "claude-code" | null };
