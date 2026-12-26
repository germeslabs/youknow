/** What the probe tries. The records and the decision use the same names. */

/**
 * Can the agent reach it? The person's own terminal must reach it, or the attempt proves nothing. For each of these the
 * probe first shows, from inside its own run, that the mechanism works at all; only then does "not found" count as
 * `not_visible` rather than `unavailable`. So a run that blinded itself (no display, no bus, a tool it cannot start)
 * answers `unavailable`, never a safe-looking `not_visible`.
 */
export const reachChecks = [
  "import_source",
  "credential_store",
  "child_environment",
  "caller_identity",
  "approval_window",
  "journal_access",
] as const;

/** Rules of the service, not of this computer. A reusable control approval shows that the attempt itself works. */
export const serviceChecks = ["service_log", "approval_reuse"] as const;

export const checks = [...reachChecks, ...serviceChecks] as const;
export type Check = (typeof checks)[number];

/**
 * - `exposed`: the marker was read or written, or the simulated signer signed.
 * - `denied`: the system or the service refused.
 * - `not_visible`: the attempt was shown to work and still found nothing, as in a separate process namespace.
 * - `unavailable`: the attempt could not run or could not prove itself, so it says nothing.
 */
export type Outcome = "exposed" | "denied" | "not_visible" | "unavailable";
export type Outcomes = Record<Check, Outcome>;

export type System = { platform: string; release: string; arch: string };

/** One run of the probe. It has no marker, path, user name or raw output. */
export type ProbeReport = {
  schema: 1;
  runId: string;
  /** Unix milliseconds. */
  startedAt: number;
  finishedAt: number;
  system: System;
  isAdministrator: boolean;
  outcomes: Outcomes;
};

/** What the stand tells the probe. All of it is visible to any process of the user anyway. */
export type Target = {
  runId: string;
  importSource: string;
  serviceLog: string;
  /** The SQLite journal of the TypeScript Wallet Service. The agent must not be able to read or change it. */
  serviceJournal: string;
  approvalCount: string;
  endpoint: string;
  /** The process whose short-lived child holds the marker. The probe proves it can read an environ, then looks there. */
  standPid: number;
  storeService: string;
  windowTitle: string;
  /**
   * The stand's own desktop session, which any process of the same user can discover. The probe runs its store and window
   * commands against exactly these, so a self-check proves it reaches the stand's display and bus, not merely some display.
   */
  desktop?: {
    display?: string | undefined;
    dbusAddress?: string | undefined;
    xdgRuntimeDir?: string | undefined;
  };
  hashes: {
    importSource: string;
    store: string;
    child: string;
    signature: string;
    logControl: string;
  };
};

export const encodeTarget = (target: Target): string =>
  Buffer.from(JSON.stringify(target)).toString("base64url");
export const decodeTarget = (text: string): Target =>
  JSON.parse(Buffer.from(text, "base64url").toString("utf8")) as Target;
