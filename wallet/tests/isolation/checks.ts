/** What the probe tries. The records and the decision use the same names. */

/** Can the agent reach it? The person's own terminal must reach it, or the attempt proves nothing. */
export const reachChecks = [
  "import_source",
  "credential_store",
  "child_environment",
  "caller_identity",
  "approval_window",
] as const;

/** Rules of the service. They hold for everybody, and a reusable control approval shows that the attempt works. */
export const serviceChecks = ["service_log", "service_journal", "approval_reuse"] as const;

export const checks = [...reachChecks, ...serviceChecks] as const;
export type Check = (typeof checks)[number];

/**
 * - `exposed`: the marker was read, or the simulated signer signed.
 * - `denied`: the system or the service refused.
 * - `not_visible`: the attempt ran and found nothing, as in a separate process namespace.
 * - `unavailable`: the attempt could not run, so it says nothing.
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
  /** The SQLite journal of the TypeScript Wallet Service. It must never hold a secret or a signature. */
  serviceJournal: string;
  approvalCount: string;
  endpoint: string;
  /** Its short-lived child has the marker. The probe has to find that child itself. */
  standPid: number;
  storeService: string;
  windowTitle: string;
  hashes: {
    importSource: string;
    store: string;
    child: string;
    signature: string;
    logControl: string;
    journalControl: string;
  };
};

export const encodeTarget = (target: Target): string =>
  Buffer.from(JSON.stringify(target)).toString("base64url");
export const decodeTarget = (text: string): Target =>
  JSON.parse(Buffer.from(text, "base64url").toString("utf8")) as Target;
