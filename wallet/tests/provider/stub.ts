import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import type { SecretStore } from "#/contracts/service";
import { type CdpLaunch, createAccountReader, type ReadReport } from "#/wallet/providers/coinbase";
import { buyer, fakeSecretStore, marker, profileKey, usdc } from "../support/fakes";
import cdpTools from "./cdp-tools-2.0.182.json";

export type Fault =
  | { kind: "hang" | "flood" | "wrong-id" }
  | { kind: "exit"; code: number }
  | { kind: "raw" | "error"; text: string }
  | { kind: "bytes"; hex: string }
  | { kind: "result" | "twice"; result: unknown };

export type Scenario = {
  version?: string;
  tools?: unknown;
  /** By JSON-RPC method, or by tool for `tools/call`. */
  faults?: Record<string, Fault>;
  accounts?: readonly unknown[][];
  balances?: readonly unknown[][];
  projectPolicies?: readonly unknown[][];
  accountPolicies?: Record<string, unknown>;
  /** The address under which the stub reports how it was started. */
  probe?: string;
};

export const signal = new AbortController().signal;

export const balance = (amount: string, contractAddress: string = usdc, decimals = 6) => ({
  amount: { amount, decimals },
  token: { network: "base-sepolia", symbol: "ANY", name: "Any", contractAddress },
});

/** A package folder with the stub in it, and a release that names exactly these files. */
export function stubPackage(scenario: Scenario = {}): CdpLaunch {
  const packageFolder = mkdtempSync(join(tmpdir(), "youknow-cdp-stub-"));
  onTestFinished(() => rmSync(packageFolder, { recursive: true, force: true }));
  const version = "2.0.182";
  const contents: Record<string, string> = {
    "package.json": '{"type":"module"}',
    "dist/index.js": readFileSync(join(import.meta.dirname, "stub-cdp.mjs"), "utf8"),
    "dist/scenario.json": JSON.stringify({
      version,
      tools: cdpTools,
      accounts: [[]],
      balances: [[]],
      projectPolicies: [[]],
      accountPolicies: {},
      ...scenario,
    }),
  };
  mkdirSync(join(packageFolder, "dist"));
  const files: Record<string, string> = {};
  for (const [name, content] of Object.entries(contents)) {
    writeFileSync(join(packageFolder, name), content);
    files[name] = createHash("sha256").update(content).digest("hex");
  }
  return {
    nodePath: process.execPath,
    packageFolder,
    release: { version, integrity: "stub", files },
    timeoutMs: 10_000,
  };
}

/** A reader on the stub with a store that already holds the markers. */
export async function stubReader(
  scenario: Scenario = {},
  { launch = {}, secrets }: { launch?: Partial<CdpLaunch>; secrets?: SecretStore } = {},
) {
  const store = secrets ?? fakeSecretStore();
  await store.stage(profileKey, marker);
  await store.commit(profileKey, buyer);
  const reports: ReadReport[] = [];
  const reader = createAccountReader({
    launch: { ...stubPackage(scenario), ...launch },
    secrets: store,
    report: (entry) => reports.push(entry),
  });
  return { reader, reports };
}
