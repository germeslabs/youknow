import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import { renewLease, saveStep, takeLease } from "./worker-status";

it("does not block the process for long while the site holds the database", () => {
  const folder = mkdtempSync(join(tmpdir(), "youknow-lock-"));
  const path = join(folder, "app.sqlite");
  const worker = openDatabase(path);
  const site = openDatabase(path);
  try {
    takeLease(worker, "me", 1_000);
    site.exec("BEGIN IMMEDIATE");
    const startedAt = performance.now();
    expect(() => renewLease(worker, "me", 2_000)).toThrow("locked");
    expect(() => saveStep(worker, "me", "events", 2_000)).toThrow("locked");
    expect(performance.now() - startedAt).toBeLessThan(2_000);

    site.exec("COMMIT");
    expect(renewLease(worker, "me", 3_000)).toBe(true);
    // Every other write waits as long as before.
    expect(worker.prepare("PRAGMA busy_timeout").get()).toEqual({ timeout: 5_000 });
  } finally {
    worker.close();
    site.close();
    rmSync(folder, { recursive: true });
  }
});
