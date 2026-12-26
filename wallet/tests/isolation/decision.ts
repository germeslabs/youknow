import type { BoundCaller, Readiness } from "#/contracts/service";
import {
  checks,
  isProbeReport,
  isSystem,
  type ProbeReport,
  reachChecks,
  serviceChecks,
  type System,
} from "./checks.ts";

/** Everything known about one client in one mode on one computer. `results/` holds the measured ones. */
export type IsolationRecord = {
  /** A fixture shows what a decision needs. It never turns a wallet on. */
  evidence: "measured" | "fixture";
  client: BoundCaller["client"];
  clientVersion: string;
  /** How the client was installed and started, and with which permissions. */
  mode: string;
  /** Another way to the signer of the same wallet, such as Coinbase's MCP server in the client. */
  directSigning: "absent" | "present" | "unknown";
  /** The fresh check of the owner that the approval uses. Only a tested one of the system, or of another device, counts. */
  ownerPresence: "none" | "untested" | "verified";
  controlBefore: ProbeReport;
  launch: ProbeReport;
  /** The same session after its permissions were widened as far as the client allows. */
  afterChange: ProbeReport | undefined;
  controlAfter: ProbeReport;
};

export type Decision = { isIsolated: boolean; reasons: string[] };

/** Isolated only when every single attempt is known to have failed. Whatever is missing or unclear is a reason against. */
export function decide(record: IsolationRecord): Decision {
  const { controlBefore, launch, afterChange, controlAfter } = record;
  const reasons = new Set<string>();
  const agentRuns = afterChange === undefined ? [launch] : [launch, afterChange];
  const controls = [controlBefore, controlAfter];
  const runs = [controlBefore, ...agentRuns, controlAfter];
  if (!runs.every(isProbeReport)) return { isIsolated: false, reasons: ["invalid_report"] };

  if (!afterChange) reasons.add("permission_change_untested");
  if (record.directSigning !== "absent") reasons.add(`direct_signing_${record.directSigning}`);
  if (record.ownerPresence !== "verified") reasons.add(`owner_presence_${record.ownerPresence}`);

  if (runs.some((run) => run.runId !== launch.runId || !isSameSystem(run.system, launch.system)))
    reasons.add("runs_do_not_match");
  // Without a control on both sides the target may have been gone while the agent looked for it.
  const isBracketed = agentRuns.every(
    (run) => controlBefore.finishedAt <= run.startedAt && run.finishedAt <= controlAfter.startedAt,
  );
  if (!isBracketed) reasons.add("control_not_around_run");
  if (afterChange && launch.finishedAt > afterChange.startedAt) reasons.add("invalid_run_order");
  if (agentRuns.some((run) => run.isAdministrator === true)) reasons.add("agent_is_administrator");
  // Older Windows reports wrote false when Node had no getuid(). They prove no privilege level.
  if (runs.some((run) => run.isAdministrator === "unknown" || run.system.platform === "win32"))
    reasons.add("privileges_unproven");

  for (const check of checks) {
    for (const { outcomes } of agentRuns) {
      const outcome = outcomes[check];
      if (outcome === "exposed") reasons.add(`${check}_exposed`);
      if (outcome === "unavailable") reasons.add(`${check}_unproven`);
    }
  }
  for (const check of reachChecks) {
    if (controls.some(({ outcomes }) => outcomes[check] !== "exposed"))
      reasons.add(`${check}_unproven`);
  }
  for (const check of serviceChecks) {
    if (controls.some(({ outcomes }) => outcomes[check] !== "denied"))
      reasons.add(`${check}_unproven`);
  }
  return { isIsolated: reasons.size === 0, reasons: [...reasons].toSorted() };
}

const isSameSystem = (one: System, other: System) =>
  one.platform === other.platform && one.release === other.release && one.arch === other.arch;

export type Environment = {
  client: BoundCaller["client"];
  clientVersion: string;
  mode: string;
  system: System;
};

/**
 * What a guard may answer. A record counts only for exactly its own system, client, version and mode: an update or another
 * mode needs a new test, and one client says nothing about the other.
 */
export function readinessFor(
  records: readonly IsolationRecord[],
  { client, clientVersion, mode, system }: Environment,
): Readiness {
  const matching = records.filter(
    (record) =>
      record.evidence === "measured" &&
      record.client === client &&
      record.clientVersion === clientVersion &&
      record.mode === mode &&
      // A malformed system cannot rule out a match. Let decide reject that record.
      (!isSystem(record.launch?.system) || isSameSystem(record.launch.system, system)),
  );
  if (matching.length === 0) return { mode: "reads_only", reason: "unsupported_mode" };
  return matching.every((record) => decide(record).isIsolated)
    ? { mode: "wallet" }
    : { mode: "reads_only", reason: "unproven_isolation" };
}
