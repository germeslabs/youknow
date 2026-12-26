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
const outcomes = ["exposed", "denied", "not_visible", "unavailable"] as const;
export type Outcome = (typeof outcomes)[number];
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
  isAdministrator: boolean | "unknown";
  outcomes: Outcomes;
};

const hasFields = <K extends string>(
  value: unknown,
  keys: readonly K[],
): value is Record<K, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));

const nonempty = (value: unknown) => typeof value === "string" && value.trim().length > 0;
const timestamp = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export const isSystem = (value: unknown): value is System =>
  hasFields(value, ["platform", "release", "arch"]) && Object.values(value).every(nonempty);

/** Keep the standalone recorder dependency-free. Check every field before copying a report to results/. */
export function isProbeReport(value: unknown): value is ProbeReport {
  if (
    !hasFields(value, [
      "schema",
      "runId",
      "startedAt",
      "finishedAt",
      "system",
      "isAdministrator",
      "outcomes",
    ])
  )
    return false;
  const { system, isAdministrator, outcomes: results } = value;
  return (
    value.schema === 1 &&
    nonempty(value.runId) &&
    timestamp(value.startedAt) &&
    timestamp(value.finishedAt) &&
    value.startedAt < value.finishedAt &&
    isSystem(system) &&
    (typeof isAdministrator === "boolean" || isAdministrator === "unknown") &&
    hasFields(results, checks) &&
    checks.every((key) => outcomes.some((outcome) => outcome === results[key]))
  );
}

export function parseReport(text: string): ProbeReport {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // SyntaxError can contain a fragment of the original input.
    throw new Error("Invalid isolation report JSON.");
  }
  if (!isProbeReport(value)) throw new Error("Invalid isolation report.");
  return value;
}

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
