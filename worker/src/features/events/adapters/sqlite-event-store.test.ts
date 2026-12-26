import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import { createSqliteEventStore } from "./sqlite-event-store";

const market: Deployment = {
  chainId: 84532,
  market: `0x${"a".repeat(40)}`,
  abi: 1,
  deployBlock: 1,
  usdc: "0xusdc",
  priceSource: "0xprices",
};

it("gives up after a second when the site holds the database, and leaves the usual wait unchanged", () => {
  const folder = mkdtempSync(join(tmpdir(), "youknow-events-"));
  const path = join(folder, "test.db");
  const worker = openDatabase(path);
  const site = openDatabase(path);
  const usualWait = () => worker.prepare("PRAGMA busy_timeout").get()?.timeout;
  try {
    const store = createSqliteEventStore(worker);
    store.replaceEvents(market, { from: 1, to: 10 }, [], undefined);
    const before = usualWait();

    site.exec("BEGIN IMMEDIATE");
    for (const write of [
      () => store.replaceEvents(market, { from: 11, to: 20 }, [], 10),
      () => store.saveCaughtUp(market, 1_800_000_000),
    ]) {
      const startedAt = performance.now();
      expect(write).toThrow("locked");
      const waited = performance.now() - startedAt;
      expect(waited).toBeGreaterThan(500);
      expect(waited).toBeLessThan(2_500);
    }
    site.exec("ROLLBACK");

    expect(usualWait()).toBe(before);
    expect(store.loadCursor(market)).toEqual({ blockNumber: 10, caughtUpTo: null });
  } finally {
    worker.close();
    site.close();
    rmSync(folder, { recursive: true });
  }
});
