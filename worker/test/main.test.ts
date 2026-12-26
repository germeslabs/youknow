import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Runs the built file, the same one that goes into the image. */
const main = fileURLToPath(new URL("../dist/main.js", import.meta.url));
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "youknow-worker-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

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
  const worker = start({ SQLITE_PATH: "data/app.sqlite" });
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
