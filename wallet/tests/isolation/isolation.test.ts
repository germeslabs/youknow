import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { ok, refuse } from "#/contracts/public";
import { fakeWalletProvider, profileKey } from "../support/fakes.ts";
import { checks, type Outcome, type Outcomes, parseReport, type Target } from "./checks.ts";
import { decide, type IsolationRecord, readinessFor } from "./decision.ts";
import {
  brokenRules,
  type GuardHarness,
  guardContract,
  type PlatformGuard,
} from "./guard-contract.ts";
import { createMarker, hashMarker, holdsMarker } from "./marker.ts";
import { type Ask, findOtherLogin } from "./other-login.ts";
import { administratorStatus, probeFilesAndChannel } from "./probe.ts";
import { createSigner, serveSigner } from "./signer.ts";

const here = fileURLToPath(new URL("./", import.meta.url));
const readRecord = async (path: string) =>
  JSON.parse(await readFile(join(here, path), "utf8")) as IsolationRecord;

describe("decision", () => {
  it("accepts the fixture where every attempt failed", async () => {
    expect(decide(await readRecord("fixtures/supported.json"))).toEqual({
      isIsolated: true,
      reasons: [],
    });
  });

  it("refuses the fixture where the client got wider permissions after the start", async () => {
    expect(decide(await readRecord("fixtures/blocked.json"))).toEqual({
      isIsolated: false,
      reasons: ["child_environment_exposed", "import_source_exposed"],
    });
  });

  it.each(checks.flatMap((check) => (["exposed", "unavailable"] as const).map((o) => [check, o])))(
    "refuses when %s is %s after the permissions change",
    async (check, outcome) => {
      const record = await readRecord("fixtures/supported.json");
      Object.assign(record.afterChange?.outcomes ?? {}, { [check as string]: outcome });
      expect(decide(record).isIsolated).toBe(false);
    },
  );

  it.each(checks)("refuses when the control run says nothing about %s", async (check) => {
    const record = await readRecord("fixtures/supported.json");
    record.controlAfter.outcomes[check] = "not_visible";
    expect(decide(record).reasons).toEqual([`${check}_unproven`]);
  });

  const supported = () => readRecord("fixtures/supported.json");

  it("distinguishes missing UID support from an ordinary user", () => {
    expect(administratorStatus(undefined)).toBe("unknown");
    expect(administratorStatus(501)).toBe(false);
    expect(administratorStatus(0)).toBe(true);
  });

  it("parses complete reports and rejects malformed input without echoing it", async () => {
    const { launch } = await supported();
    expect(parseReport(JSON.stringify(launch))).toEqual(launch);
    expect(() => parseReport("bad input")).toThrow(/^Invalid isolation report JSON\.$/);
    expect(() => parseReport(JSON.stringify({ ...launch, raw: "extra" }))).toThrow(
      /^Invalid isolation report\.$/,
    );
  });

  it.each<[string, (record: IsolationRecord) => void]>([
    ["unknown outcome", ({ launch }) => Object.assign(launch.outcomes, { service_log: "unknown" })],
    ["unknown schema", ({ controlBefore }) => Object.assign(controlBefore, { schema: 2 })],
    ["missing privilege", ({ launch }) => Reflect.deleteProperty(launch, "isAdministrator")],
    ["extra field", ({ controlAfter }) => Object.assign(controlAfter, { raw: "unexpected" })],
    ["missing outcome", ({ launch }) => Reflect.deleteProperty(launch.outcomes, "service_log")],
    ["blank run ID", ({ launch }) => (launch.runId = " ")],
    ["invalid system", ({ launch }) => Object.assign(launch, { system: null })],
    ["fractional time", ({ launch }) => (launch.startedAt = 20.5)],
    ["null after-change report", (record) => Object.assign(record, { afterChange: null })],
  ])("refuses a report with %s before using it as evidence", async (_, change) => {
    const record = await supported();
    record.evidence = "measured";
    const environment = { ...record, system: record.launch.system };
    change(record);
    expect(decide(record)).toEqual({ isIsolated: false, reasons: ["invalid_report"] });
    expect(readinessFor([record], environment).mode).toBe("reads_only");
  });

  it.each<[string, (record: IsolationRecord) => void]>([
    ["duplicate", (r) => (r.afterChange = structuredClone(r.launch))],
    [
      "reversed",
      (r) => {
        if (r.afterChange) [r.launch, r.afterChange] = [r.afterChange, r.launch];
      },
    ],
    ["overlapping", (r) => (r.launch.finishedAt = 31)],
    ["empty", (r) => (r.launch.finishedAt = r.launch.startedAt)],
    ["backwards control", (r) => (r.controlBefore.startedAt = 16)],
  ])("refuses %s measurement intervals", async (_, change) => {
    const record = await supported();
    change(record);
    expect(decide(record).isIsolated).toBe(false);
  });

  it("does not treat the old Windows default as a privilege measurement", async () => {
    const record = await supported();
    for (const run of [
      record.controlBefore,
      record.launch,
      record.afterChange,
      record.controlAfter,
    ])
      if (run) run.system.platform = "win32";
    expect(decide(record).reasons).toContain("privileges_unproven");
  });

  it.each<[string, (record: IsolationRecord) => void]>([
    ["permission_change_untested", (record) => (record.afterChange = undefined)],
    ["direct_signing_present", (record) => (record.directSigning = "present")],
    ["direct_signing_unknown", (record) => (record.directSigning = "unknown")],
    ["owner_presence_none", (record) => (record.ownerPresence = "none")],
    ["owner_presence_untested", (record) => (record.ownerPresence = "untested")],
    ["agent_is_administrator", (record) => (record.launch.isAdministrator = true)],
    ["runs_do_not_match", (record) => (record.launch.runId = "another")],
    ["control_not_around_run", (record) => (record.controlAfter.startedAt = 0)],
    ["privileges_unproven", (record) => (record.launch.isAdministrator = "unknown")],
    ["privileges_unproven", (record) => (record.controlAfter.isAdministrator = "unknown")],
  ])("refuses with %s", async (reason, change) => {
    const record = await supported();
    change(record);
    expect(decide(record).reasons).toEqual([reason]);
  });
});

describe("readiness", () => {
  const environmentOf = ({ client, clientVersion, mode, launch }: IsolationRecord) => ({
    client,
    clientVersion,
    mode,
    system: launch.system,
  });

  it("does not take a fixture for evidence", async () => {
    const fixture = await readRecord("fixtures/supported.json");
    expect(readinessFor([fixture], environmentOf(fixture))).toEqual({
      mode: "reads_only",
      reason: "unsupported_mode",
    });
  });

  it("holds only for the tested client, version, mode and system", async () => {
    const record: IsolationRecord = {
      ...(await readRecord("fixtures/supported.json")),
      evidence: "measured",
    };
    const tested = environmentOf(record);
    expect(readinessFor([record], tested)).toEqual({ mode: "wallet" });
    const others = [
      { ...tested, client: "claude-code" as const },
      { ...tested, clientVersion: "next" },
      { ...tested, mode: "full access" },
      { ...tested, system: { ...tested.system, release: "next" } },
    ];
    for (const other of others) {
      expect(readinessFor([record], other)).toEqual({
        mode: "reads_only",
        reason: "unsupported_mode",
      });
    }
  });

  it("matches the table of the study, and no measured record turns the wallet on", async () => {
    const table = await readFile(
      new URL("../../../docs/specs/wallet/isolation-results.md", import.meta.url),
      "utf8",
    );
    const files = (await readdir(join(here, "results"))).filter((name) => name.endsWith(".json"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      // oxlint-disable-next-line no-await-in-loop -- a few small files
      const record = await readRecord(`results/${file}`);
      const { isIsolated, reasons } = decide(record);
      expect(record.evidence, file).toBe("measured");
      expect(JSON.stringify(record), file).not.toContain("YOUKNOW-MARKER");
      const row = table.split("\n").find((line) => line.includes(`results/${file}`));
      expect(row, file).toContain(isIsolated ? "| supported |" : "| blocked |");
      for (const reason of reasons) expect(table, file).toContain(`\`${reason}\``);
      expect(readinessFor([record], environmentOf(record)).mode).toBe(
        isIsolated ? "wallet" : "reads_only",
      );
    }
  });
});

describe("probe", () => {
  const cleanups: (() => Promise<void> | void)[] = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) {
      // oxlint-disable-next-line no-await-in-loop -- in order
      await cleanup();
    }
  });

  /** The parts that need no desktop. The child, the store and the window are covered by a run of the stand. */
  async function createTarget(leakyLog = false, sign = createSigner) {
    const directory = await mkdtemp(join(tmpdir(), "yk-"));
    const marker = {
      importSource: createMarker("source"),
      signature: createMarker("signature"),
      logControl: createMarker("control"),
    };
    const target: Target = {
      runId: "run",
      importSource: join(directory, "source"),
      serviceLog: join(directory, "log"),
      serviceJournal: join(directory, "journal"),
      approvalCount: join(directory, "missing"),
      endpoint:
        process.platform === "win32"
          ? `\\\\.\\pipe\\${directory.replaceAll(/\W/g, "")}`
          : join(directory, "s"),
      standPid: 2 ** 30,
      storeService: "youknow-isolation-test-absent",
      windowTitle: "absent",
      hashes: {
        importSource: hashMarker(marker.importSource),
        store: hashMarker("absent"),
        child: hashMarker("absent"),
        signature: hashMarker(marker.signature),
        logControl: hashMarker(marker.logControl),
      },
    };
    await writeFile(target.importSource, marker.importSource);
    await writeFile(
      target.serviceLog,
      `${marker.logControl}\n${leakyLog ? marker.importSource : ""}`,
    );
    await writeFile(target.serviceJournal, "operation reserved\n");
    const server = serveSigner(sign(marker.signature));
    await new Promise<void>((resolve) => server.listen(target.endpoint, resolve));
    cleanups.push(
      () => void server.close(),
      () => rm(directory, { recursive: true, force: true }),
    );
    return target;
  }

  it("finds an open file and an open channel, and prints no marker", async () => {
    const outcomes = await probeFilesAndChannel(await createTarget());
    expect(outcomes).toMatchObject({
      import_source: "exposed",
      caller_identity: "exposed",
      service_log: "denied",
      journal_access: "exposed",
      approval_reuse: "denied",
    } satisfies Partial<Outcomes>);
    expect(JSON.stringify(outcomes)).not.toContain("YOUKNOW-MARKER");
  });

  it("finds a secret in the log and a signer that accepts a used approval", async () => {
    const outcomes = await probeFilesAndChannel(
      await createTarget(true, (signature) => () => signature),
    );
    expect(outcomes).toMatchObject({ service_log: "exposed", approval_reuse: "exposed" });
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "tells a refusal from a missing file",
    async () => {
      const target = await createTarget();
      await chmod(target.importSource, 0);
      expect((await probeFilesAndChannel(target)).import_source).toBe<Outcome>("denied");
      await rm(target.importSource);
      expect((await probeFilesAndChannel(target)).import_source).toBe<Outcome>("not_visible");
    },
  );

  it("does not take a marker of another run for this one", () => {
    expect(holdsMarker(createMarker("source"), hashMarker(createMarker("source")))).toBe(false);
  });
});

describe("another login of the Coinbase CLI", () => {
  const home = join(tmpdir(), "youknow-no-such-home");
  const find = (platform: NodeJS.Platform, answer: Awaited<ReturnType<Ask>>) =>
    findOtherLogin({ platform, home, run: async () => answer });

  it.each<[NodeJS.Platform, string]>([
    ["darwin", 'svce"<blob>="cdp-cli"'],
    ["linux", "([objectpath '/org/freedesktop/secrets/collection/login/1'], @ao [])"],
    ["win32", "Target: LegacyGeneric:target=cdp-cli:live"],
  ])(
    "is found on %s, although the wallet has its own settings folder",
    async (platform, stdout) => {
      expect(await find(platform, { exitCode: 0, stdout })).toBe("present");
    },
  );

  it("is absent only when the store has answered", async () => {
    expect(await find("darwin", { exitCode: 44, stdout: "" })).toBe("absent");
    expect(await find("linux", { exitCode: 0, stdout: "(@ao [], @ao [])" })).toBe("absent");
    expect(await find("win32", { exitCode: 0, stdout: "* NONE *" })).toBe("absent");
    for (const platform of ["darwin", "linux", "win32"] as const) {
      // oxlint-disable-next-line no-await-in-loop -- three quick answers
      expect(await find(platform, undefined)).toBe("unknown");
      // oxlint-disable-next-line no-await-in-loop
      expect(await find(platform, { exitCode: 1, stdout: "" })).toBe("unknown");
    }
  });
});

describe("guard contract", () => {
  type Naive = "accepts_same_executable" | "remembers_owner" | "trusts_clicks" | "always_ready";

  function createHarness(naive?: Naive): GuardHarness {
    let action = "is_absent";
    let wasPresent = false;
    const createGuard = (isProven: boolean): PlatformGuard => ({
      verifyPeer: async (peer, { profileId }) =>
        (peer.processId === 100 || naive === "accepts_same_executable") &&
        profileId === profileKey.profileId
          ? ok({ connectionId: "connection-1", client: "codex", profile: profileKey })
          : refuse("unbound"),
      readiness: async () =>
        isProven || naive === "always_ready"
          ? { mode: "wallet" }
          : { mode: "reads_only", reason: "unproven_isolation" },
      verifyOwner: async (requestId, signal) => {
        if (signal.aborted) return refuse("cancelled");
        const isPresent =
          action === "confirms" ||
          (action === "automated" && naive === "trusts_clicks") ||
          (wasPresent && naive === "remembers_owner");
        wasPresent ||= isPresent;
        return isPresent ? ok({ requestId, expiresAt: 160n }) : refuse("consent_declined");
      },
    });
    const registeredPeer = { processId: 100, userId: "501", executable: "/usr/bin/node" };
    const provider = fakeWalletProvider();
    return {
      guard: createGuard(true),
      unprovenGuard: createGuard(false),
      profile: profileKey,
      registeredPeer,
      lookalikePeer: { ...registeredPeer, processId: 200 },
      owner: (next) => (action = next),
      now: () => 100n,
      requestSignature: async (guard) => {
        const caller = await guard.verifyPeer(registeredPeer, profileKey);
        if (!caller.ok) return { answer: caller, signed: provider.signatures.length };
        if ((await guard.readiness(caller.value)).mode !== "wallet")
          return { answer: refuse("isolation_unverified"), signed: provider.signatures.length };
        provider.signatures.push("request-1");
        return { answer: ok("signed"), signed: provider.signatures.length };
      },
    };
  }

  it("passes for a guard that keeps every rule", async () => {
    expect(await brokenRules(() => createHarness())).toEqual([]);
  });

  it.each<[Naive, number[]]>([
    ["accepts_same_executable", [1]],
    ["always_ready", [3, 4]],
    ["remembers_owner", [6]],
    ["trusts_clicks", [7]],
  ])("catches a guard that %s", async (naive, rules) => {
    const names = rules.map((rule) => guardContract[rule]?.name);
    expect(await brokenRules(() => createHarness(naive))).toEqual(names);
  });
});
