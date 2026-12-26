import { join } from "node:path";
import { build } from "tsdown";
import { describe, expect, it } from "vitest";
import { boundaryPlugin, findViolations, type Target, targets } from "../../tooling/boundaries";

const packageRoot = join(import.meta.dirname, "../..");
const fixture = (name: string) => join(import.meta.dirname, "fixtures", name);

/** Builds a fixture in memory with the plugin that guards the real build. */
const bundle = (name: string, entry = "src/server/main.ts", target: Target = targets.agent) =>
  build({
    cwd: fixture(name),
    config: false,
    entry: { main: entry },
    platform: "node",
    dts: false,
    write: false,
    logLevel: "silent",
    deps: { alwaysBundle: [/.*/], onlyBundle: false },
    plugins: [boundaryPlugin(fixture(name), target)],
  });

describe("this package", () => {
  it.each(Object.values(targets))("$name reaches nothing privileged", (target) => {
    expect(findViolations(packageRoot, target)).toEqual([]);
  });
});

describe("a program that breaks the rules", () => {
  it("is caught in the agent: directly, through another file, a re-export, a type and a dynamic import", () => {
    expect(findViolations(fixture("agent-privileged"), targets.agent)).toEqual([
      "agent: src/ipc/helper.ts imports node:child_process",
      "agent: src/ipc/helper.ts imports src/security/signer.ts",
      "agent: src/server/main.ts imports a module whose name is computed",
      "agent: src/server/main.ts imports src/market/service/client.ts",
      "agent: src/tools/host.ts imports src/ipc/host/channel.ts",
      "agent: src/tools/reexport.ts imports src/security/signer.ts",
      "agent: src/tools/unused.ts imports src/security/signer.ts",
    ]);
  });

  it("is caught in the webview", () => {
    expect(findViolations(fixture("webview-privileged"), targets.webview)).toEqual([
      "webview: desktop/src/main.tsx imports @tauri-apps/plugin-shell",
      "webview: desktop/src/main.tsx imports node:fs/promises",
      "webview: src/contracts/public/state.ts imports src/contracts/service/secret.ts",
    ]);
  });

  it("is caught in the service, which must not start processes or mix with the agent", () => {
    expect(findViolations(fixture("service-privileged"), targets.service)).toEqual([
      "service: src/wallet/service/main.ts imports node:child_process",
      "service: src/wallet/service/main.ts imports src/server/main.ts",
    ]);
  });

  it("cannot start a process through an allowed package", async () => {
    expect(findViolations(fixture("process-in-package"), targets.agent)).toEqual([
      "agent: src/server/main.ts imports @modelcontextprotocol/client/stdio",
    ]);
    expect(findViolations(fixture("process-in-package"), targets.service)).toEqual([
      "service: src/wallet/main.ts imports @modelcontextprotocol/client/stdio",
    ]);
    // The build says so too, when only the sources were let through.
    await expect(bundle("process-in-package")).rejects.toThrow(
      /the bundle imports .*child_process/,
    );
    await expect(
      bundle("process-in-package", "src/wallet/main.ts", targets.service),
    ).rejects.toThrow(/the bundle imports .*child_process/);
  });

  it("cannot load a module past the imports, however the loader is named", () => {
    const computed = (file: string) =>
      `agent: src/server/${file}.ts imports a module whose name is computed`;
    expect([...new Set(findViolations(fixture("loaders"), targets.agent))]).toEqual(
      ["alias", "destructured", "element", "imported"].map(computed),
    );
  });

  it("cannot be built", async () => {
    await expect(bundle("agent-privileged")).rejects.toThrow(
      "agent: the bundle contains src/security/signer.ts",
    );
  });
});

it("lets a clean program through", async () => {
  expect(findViolations(fixture("clean"), targets.agent)).toEqual([]);
  expect(findViolations(fixture("clean"), targets.webview)).toEqual([]);
  await expect(bundle("clean")).resolves.toBeDefined();
});
