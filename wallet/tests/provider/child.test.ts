import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { childEnvironment } from "#/wallet/providers/coinbase/launch";
import { openSession } from "#/wallet/providers/coinbase/session";
import { marker, profileKey } from "../support/fakes";
import cdpTools from "./cdp-tools-2.0.182.json";
import { type Fault, signal, stubPackage, stubReader } from "./stub";

const list = "cdp_evm_accounts_list";
const toolText = (text: string) => ({ content: [{ type: "text", text }], isError: false });

describe("a child that breaks", () => {
  it.each<[string, string, Fault, string]>([
    ["ends with an error at the start", "initialize", { kind: "exit", code: 3 }, "exited"],
    ["ends with an error during a call", list, { kind: "exit", code: 1 }, "exited"],
    ["ends without an error during a call", list, { kind: "exit", code: 0 }, "exited"],
    ["prints text", list, { kind: "raw", text: "Update available!\n" }, "malformed"],
    ["prints broken UTF-8", list, { kind: "bytes", hex: "7b22ff227d0a" }, "malformed"],
    ["prints a line without an end", list, { kind: "flood" }, "malformed"],
    ["answers another question", list, { kind: "wrong-id" }, "malformed"],
    ["answers with an unknown shape", list, { kind: "result", result: [] }, "unknown_shape"],
    ["answers with no JSON inside", list, { kind: "result", result: toolText("hi") }, "malformed"],
    ["leaves out a field", list, { kind: "result", result: toolText("{}") }, "malformed"],
    ["is limited by Coinbase", list, { kind: "error", text: "HTTP 429: slow" }, "rate_limited"],
    ["cannot reach Coinbase", list, { kind: "error", text: "fetch failed" }, "request_failed"],
  ])("%s", async (_, step, fault, outcome) => {
    const { reader, reports } = await stubReader({ faults: { [step]: fault } });
    expect(await reader.listAccounts(profileKey, signal)).toEqual({
      ok: false,
      error: { code: outcome === "rate_limited" ? "rate_limited" : "provider_unavailable" },
    });
    expect(reports).toMatchObject([{ outcome }]);
  });

  it("is stopped when it hangs", async () => {
    const { reader, reports } = await stubReader(
      { faults: { [list]: { kind: "hang" } } },
      { launch: { timeoutMs: 1500 } },
    );
    expect(await reader.listAccounts(profileKey, signal)).toMatchObject({ ok: false });
    expect(reports).toMatchObject([{ outcome: "timeout" }]);
  });

  it("is stopped when the owner cancels", async () => {
    const { reader, reports } = await stubReader({ faults: { [list]: { kind: "hang" } } });
    const owner = new AbortController();
    const answer = reader.listAccounts(profileKey, owner.signal);
    setTimeout(() => owner.abort(), 300);
    expect(await answer).toEqual({ ok: false, error: { code: "cancelled" } });
    expect(reports).toMatchObject([{ outcome: "cancelled" }]);
    expect(await reader.listAccounts(profileKey, owner.signal)).toEqual({
      ok: false,
      error: { code: "cancelled" },
    });
  });

  it("does not start with a wrong path or a key that is no text for an environment", async () => {
    const lost = await stubReader({}, { launch: { nodePath: "/nowhere/node" } });
    expect(await lost.reader.listAccounts(profileKey, signal)).toMatchObject({ ok: false });
    expect(lost.reports).toMatchObject([{ outcome: "not_started" }]);

    // Node refuses it with an error that quotes the value.
    const key = { keyId: "id", keySecret: "MARKER\0KEY" };
    expect(await openSession(stubPackage(), key, signal)).toEqual({
      ok: false,
      failure: "not_started",
    });
  });
});

describe("the pinned version", () => {
  it("is refused when a file has changed, is missing, or settings lie next to it", async () => {
    const changed = stubPackage();
    appendFileSync(join(changed.packageFolder, "dist/index.js"), "\n");
    const missing = stubPackage();
    rmSync(join(missing.packageFolder, "package.json"));
    const configured = stubPackage();
    mkdirSync(join(configured.packageFolder, "no-config"));
    for (const launch of [changed, missing, configured, { ...changed, packageFolder: "dist" }]) {
      const { reader, reports } = await stubReader({}, { launch });
      expect(await reader.listAccounts(profileKey, signal)).toMatchObject({ ok: false });
      expect(reports).toMatchObject([{ outcome: "artifact_mismatch" }]);
    }
  });

  const [first, ...others] = cdpTools;
  it.each([
    ["another version", { version: "2.0.183" }],
    ["a missing tool", { tools: others }],
    ["a tool that is there twice", { tools: [...cdpTools, first] }],
    [
      "a new argument",
      {
        tools: cdpTools.map((tool) => ({
          ...tool,
          inputSchema: {
            ...tool.inputSchema,
            properties: { ...tool.inputSchema.properties, url: { type: "string" } },
          },
        })),
      },
    ],
  ])("is refused with %s", async (_, scenario) => {
    const { reader, reports } = await stubReader(scenario);
    expect(await reader.listAccounts(profileKey, signal)).toMatchObject({ ok: false });
    expect(reports).toMatchObject([{ outcome: "unknown_shape" }]);
  });
});

it("gives every child a new environment name, so that no saved login matches", () => {
  const system = { platform: "win32", systemRoot: "C:\\Windows" } as const;
  const one = childEnvironment(marker, "/app/cdp", system);
  const other = childEnvironment(marker, "/app/cdp", system);
  expect(one.CDP_ENV).toMatch(/^live-youknow-[0-9a-f]{16}$/);
  expect(one.CDP_ENV).not.toBe(other.CDP_ENV);
  expect(one.CDP_URL).toBe("https://api.cdp.coinbase.com/platform/v2");
  expect(one.SystemRoot).toBe("C:\\Windows");
  // `marker` has the Wallet Secret too, and it is not copied.
  expect(JSON.stringify(one)).not.toContain(marker.walletSecret);
});
