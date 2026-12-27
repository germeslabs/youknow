import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { onTestFinished } from "vitest";
import { ok, refuse } from "#/contracts/public";
import type { NativeHost } from "#/contracts/service";
import { type CdpReport, createAccountReader, createSigner } from "#/wallet/providers/coinbase";
import { marker, usdc } from "../support/fakes";
import cdpTools from "./cdp-tools-2.0.182.json";

export type Fault =
  | { kind: "hang" | "wrong-id" }
  | { kind: "exit"; code: number }
  | { kind: "raw" | "error"; text: string }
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
  signature?: string;
};

export const signal = new AbortController().signal;

export const balance = (amount: string, contractAddress: string = usdc, decimals = 6) => ({
  amount: { amount, decimals },
  token: { network: "base-sepolia", symbol: "ANY", name: "Any", contractAddress },
});

/** Takes the place of the Rust host. Its own checks are tested in `wallet/desktop/crates/coinbase`. */
export function processHost(
  script: string,
  changes: Record<string, string> = {},
): Pick<NativeHost, "openCdp"> & {
  sent: Record<string, unknown>[];
  /** Resolves when every process is gone. */
  stopped: () => Promise<unknown>;
} {
  const sent: Record<string, unknown>[] = [];
  const processes: Promise<void>[] = [];
  return {
    sent,
    stopped: () => Promise.all(processes),
    openCdp: async (purpose) => {
      const env = {
        CDP_CONFIG_DIR: join(dirname(script), "nowhere"),
        CDP_ENV: "live-youknow-test",
        CDP_KEY_ID: marker.keyId,
        CDP_KEY_SECRET: marker.keySecret,
        CDP_NO_UPDATE_CHECK: "1",
        ...(purpose.kind === "sign" && { CDP_WALLET_SECRET: marker.walletSecret }),
        ...changes,
      };
      const child = spawn(process.execPath, [script, "mcp"], {
        env,
        stdio: ["pipe", "pipe", "ignore"],
      });
      processes.push(new Promise((resolve) => child.once("close", () => resolve())));
      child.stdin.on("error", () => {});
      const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
      return ok({
        exchange: async (message) => {
          sent.push(message);
          child.stdin.write(`${JSON.stringify(message)}\n`);
          if (!("id" in message)) return ok(undefined);
          const line = await lines.next();
          try {
            if (!line.done) return ok(JSON.parse(line.value) as Record<string, unknown>);
          } catch {}
          child.kill("SIGKILL");
          return refuse("provider_unavailable");
        },
        close: () => void child.kill("SIGKILL"),
      });
    },
  };
}

export function stubHost(scenario: Scenario = {}) {
  const folder = mkdtempSync(join(tmpdir(), "youknow-cdp-stub-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  copyFileSync(join(import.meta.dirname, "stub-cdp.mjs"), join(folder, "stub.mjs"));
  writeFileSync(
    join(folder, "scenario.json"),
    JSON.stringify({
      tools: cdpTools,
      accounts: [[]],
      balances: [[]],
      projectPolicies: [[]],
      accountPolicies: {},
      ...scenario,
    }),
  );
  return processHost(join(folder, "stub.mjs"));
}

export function stubReader(scenario: Scenario = {}) {
  const host = stubHost(scenario);
  const reports: CdpReport[] = [];
  const reader = createAccountReader({ host, report: (entry) => reports.push(entry) });
  return { reader, reports, host };
}

export function stubSigner(
  toTypedData: Parameters<typeof createSigner>[0]["toTypedData"],
  scenario: Scenario = {},
) {
  const host = stubHost(scenario);
  const reports: CdpReport[] = [];
  const signer = createSigner({ host, toTypedData, report: (entry) => reports.push(entry) });
  return { signer, reports, host };
}
