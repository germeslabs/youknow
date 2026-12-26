import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startStubNode } from "./stub-node";

/** Runs the built file, the same one that goes into the image. */
const main = fileURLToPath(new URL("../dist/main.js", import.meta.url));
let folder: string;
let node: Server;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "youknow-worker-"));
  node = startStubNode(0, "127.0.0.1");
  await once(node, "listening");
});
afterEach(() => {
  node.close();
  rmSync(folder, { recursive: true });
});

function start(env: Record<string, string>) {
  // An empty working directory: the file must not need node_modules.
  const child = spawn(process.execPath, [main], { cwd: folder, env });
  const worker = { child, output: "" };
  child.stdout.on("data", (chunk) => (worker.output += chunk));
  child.stderr.on("data", (chunk) => (worker.output += chunk));
  const exitCode = new Promise((resolve) => child.once("close", resolve));
  return { ...worker, exitCode, read: () => worker.output };
}

it("starts and stops cleanly on SIGTERM", async () => {
  const { port } = node.address() as AddressInfo;
  const worker = start({
    SQLITE_PATH: "data/app.sqlite",
    BASE_SEPOLIA_RPC_URL: `http://127.0.0.1:${port}`,
  });
  await vi.waitFor(() => expect(worker.read()).toContain("worker started"), 5_000);

  worker.child.kill("SIGTERM");

  expect(await worker.exitCode).toBe(0);
  expect(worker.read()).toContain('"message":"stopped"');
});

it("exits with a clear message when a variable is missing", async () => {
  const worker = start({});

  expect(await worker.exitCode).toBe(1);
  expect(worker.read()).toContain("SQLITE_PATH is not set");
});

it("runs the commands from the built file and explains a mistake", async () => {
  const file = fileURLToPath(new URL("../dist/commands.js", import.meta.url));
  const run = async (...args: string[]) => {
    const child = spawn(process.execPath, [file, ...args], {
      cwd: folder,
      env: { SQLITE_PATH: "app.sqlite" },
    });
    let output = "";
    child.stderr.on("data", (chunk) => (output += chunk));
    const code = await new Promise((resolve) => child.once("close", resolve));
    return { code, output };
  };

  const unknown = await run("open");
  expect(unknown.code).toBe(1);
  expect(unknown.output).toContain("Usage:");
  const other = await run("request-round", "demo", "--market", `0x${"9".repeat(40)}`);
  expect(other.code).toBe(1);
  expect(other.output).toContain("is not in shared/src/deployments.json");
});
