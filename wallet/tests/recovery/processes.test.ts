import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import { advanceTo, expiredUnused, open, paid, profile, reserve, steps, unwrap } from "./support";

const local = (name: string) => fileURLToPath(new URL(name, import.meta.url));

let folder: string;
let path: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "youknow-journal-"));
  path = join(folder, "journal.sqlite");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function run(...args: string[]): Promise<{ output: string; isClean: boolean }> {
  const hook = pathToFileURL(local("./resolve-hook.ts")).href;
  const child = spawn(
    process.execPath,
    ["--no-warnings", "--import", hook, local("./child.ts"), path, ...args],
    {
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  let output = "";
  child.stdout.on("data", (data) => {
    output += String(data);
  });
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ output: output.trim(), isClean: code === 0 }));
  });
}

test("services that start at the same time submit one payment", { timeout: 60_000 }, async () => {
  // The file does not exist yet, so they also race for the first migration.
  const results = await Promise.all(Array.from({ length: 8 }, () => run("buy")));
  expect(results.every(({ isClean }) => isClean)).toBe(true);
  expect(results.map(({ output }) => output).sort()).toEqual([
    ...Array.from({ length: 7 }, () => "pending_verification"),
    "submitted",
  ]);
});

test.each(steps)("a crash after %s", { timeout: 30_000 }, async (step) => {
  const { output: id, isClean } = await run("crash", step);
  expect(isClean, "it had to crash").toBe(false);

  const journal = open(path, { mayCreate: false });
  try {
    const [recovered] = unwrap(await journal.recover());
    expect(recovered?.operationId).toBe(id);
    if (steps.indexOf(step) < steps.indexOf("submitted")) {
      expect(recovered?.state).toBe("cancelled");
      expect((await reserve(journal)).isNew).toBe(true);
      return;
    }
    // The signature may have left or not, the journal looks the same. Only the chain decides, both ways.
    expect(recovered?.state).toBe("pending_verification");
    expect((await reserve(journal)).isNew, "a second payment").toBe(false);
    const isPaid = step !== "submitted";
    unwrap(await journal.settle(id, isPaid ? paid : expiredUnused));
    const { state } = unwrap(await journal.read(id, profile));
    expect(state).toBe(isPaid ? "verified" : "not_charged");
    expect((await reserve(journal)).isNew).toBe(!isPaid);
  } finally {
    journal.close();
  }
});

test("an interrupted migration starts again", { timeout: 30_000 }, async () => {
  expect((await run("migrate")).isClean).toBe(false);
  const unfinished = statSync(`${path}-journal`).size;
  expect(
    unfinished,
    "the crash left nothing unfinished, so the test proves nothing",
  ).toBeGreaterThan(0);
  const journal = open(path);
  await advanceTo(journal, "submitted");
  journal.close();
});
