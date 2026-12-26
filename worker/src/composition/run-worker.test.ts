import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { openDatabase, type SqliteDatabase } from "@youknow/shared/db";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLogger } from "#/platform/logging/logger";
import { LEASE_MS, renewLease, takeLease } from "#/platform/sqlite/worker-status";
import { runWorker } from "./run-worker";

const timing = { leaseRetryMs: 1, leaseRenewMs: 1, stopTimeoutMs: 1_000 };
const logger = createLogger({ stream: { write: () => {} } });
let db: SqliteDatabase;

beforeEach(() => {
  db = openDatabase();
});
afterEach(() => db.close());

const rows = () =>
  db
    .prepare("SELECT name FROM worker_status ORDER BY name")
    .all()
    .map((row) => row.name);

const loop = (name: string, step = async () => {}) => ({ name, intervalMs: 1, step });

it("keeps the other loops running when one fails, and records only completed steps", async () => {
  const stop = new AbortController();
  const healthy = vi.fn(async () => {});
  const failing = vi.fn(async () => {
    throw new Error("node is down");
  });
  const loops = [loop("failing", failing), loop("healthy", healthy)];
  const worker = runWorker({ db, logger, loops, timing }, stop.signal);

  await vi.waitFor(() => expect(failing.mock.calls.length).toBeGreaterThan(1));
  await vi.waitFor(() => expect(healthy.mock.calls.length).toBeGreaterThan(3));
  expect(rows()).toEqual(["healthy", "lease"]);

  stop.abort();
  expect(await worker).toBe("stopped");
  expect(rows()).toEqual(["healthy"]);
});

it("holds the lease until the step in flight has finished", async () => {
  const stop = new AbortController();
  const { promise, resolve } = Promise.withResolvers<void>();
  const step = vi.fn(() => promise);
  const worker = runWorker({ db, logger, loops: [loop("slow", step)], timing }, stop.signal);
  await vi.waitFor(() => expect(step).toHaveBeenCalled());

  stop.abort();
  await new Promise((done) => setTimeout(done, 20));
  expect(rows()).toEqual(["lease"]);

  resolve();
  expect(await worker).toBe("stopped");
  expect(rows()).toEqual(["slow"]);
});

it("gives up on a step that hangs", async () => {
  const stop = new AbortController();
  const step = vi.fn(() => new Promise<void>(() => {}));
  const worker = runWorker(
    { db, logger, loops: [loop("hanging", step)], timing: { ...timing, stopTimeoutMs: 10 } },
    stop.signal,
  );
  await vi.waitFor(() => expect(step).toHaveBeenCalled());

  stop.abort();
  expect(await worker).toBe("stop timed out");
  expect(rows()).toEqual([]);
});

it("does nothing while another worker is running, and takes over once its lease is too old", async () => {
  const stop = new AbortController();
  let time = 1_000_000;
  takeLease(db, "other", time);
  const step = vi.fn(async () => {});
  const worker = runWorker(
    { db, logger, loops: [loop("events", step)], timing, now: () => time },
    stop.signal,
  );

  time += LEASE_MS - 1;
  await new Promise((done) => setTimeout(done, 20));
  expect(step).not.toHaveBeenCalled();

  time += 1;
  await vi.waitFor(() => expect(step).toHaveBeenCalled());
  expect(renewLease(db, "other", time)).toBe(false);
  stop.abort();
  expect(await worker).toBe("stopped");
});

it("can be stopped while it waits for the lease, and leaves that lease alone", async () => {
  const stop = new AbortController();
  takeLease(db, "other", Date.now());
  const worker = runWorker({ db, logger, loops: [], timing }, stop.signal);

  stop.abort();
  expect(await worker).toBe("stopped");
  expect(rows()).toEqual(["lease"]);
});

it("starts no step on a lease it could not renew in time", async () => {
  let time = 1_000_000;
  const step = vi.fn(async () => {});
  const worker = runWorker(
    // The renewal comes too late on purpose.
    {
      db,
      logger,
      loops: [loop("events", step)],
      timing: { ...timing, leaseRenewMs: 60_000 },
      now: () => time,
    },
    new AbortController().signal,
  );
  await vi.waitFor(() => expect(step).toHaveBeenCalled());

  const steps = step.mock.calls.length;
  time += LEASE_MS - 1;
  expect(await worker).toBe("lease lost");
  expect(step).toHaveBeenCalledTimes(steps);
});

it("retries a failed renewal and keeps working", async () => {
  const stop = new AbortController();
  const step = vi.fn(async () => {});
  const worker = runWorker({ db, logger, loops: [loop("events", step)], timing }, stop.signal);
  await vi.waitFor(() => expect(step).toHaveBeenCalled());

  db.exec("ALTER TABLE worker_status RENAME TO hidden");
  await new Promise((done) => setTimeout(done, 20));
  db.exec("ALTER TABLE hidden RENAME TO worker_status");
  const steps = step.mock.calls.length;
  await vi.waitFor(() => expect(step.mock.calls.length).toBeGreaterThan(steps + 1));

  stop.abort();
  expect(await worker).toBe("stopped");
});

it("still reports a clean stop when the lease cannot be released", async () => {
  const stop = new AbortController();
  const worker = runWorker({ db, logger, loops: [], timing }, stop.signal);
  db.exec("DROP TABLE worker_status");

  stop.abort();
  expect(await worker).toBe("stopped");
});

it("stops by itself when another worker has taken the lease", async () => {
  const step = vi.fn(async () => {});
  const worker = runWorker(
    { db, logger, loops: [loop("events", step)], timing },
    new AbortController().signal,
  );
  await vi.waitFor(() => expect(step).toHaveBeenCalled());

  db.exec("UPDATE worker_status SET holder = 'other' WHERE name = 'lease'");
  expect(await worker).toBe("lease lost");
  expect(rows()).toEqual(["events", "lease"]);
});

it("keeps the lease and the pace of its loops while the site locks the database for a while", async () => {
  const folder = mkdtempSync(join(tmpdir(), "youknow-lock-"));
  const file = openDatabase(join(folder, "app.sqlite"));
  const site = openDatabase(join(folder, "app.sqlite"));
  const lines: string[] = [];
  const log = createLogger({ stream: { write: (line: string) => void lines.push(line) } });
  const stop = new AbortController();
  const step = vi.fn(async () => {});
  try {
    // The usual renewal falls into the lock. Waiting for the one after it would be too late.
    const worker = runWorker(
      {
        db: file,
        logger: log,
        loops: [{ name: "events", intervalMs: 200, step }],
        timing: { leaseRenewMs: 1_000, leaseRetryMs: 10, leaseUsableMs: 1_900 },
      },
      stop.signal,
    );
    await sleep(700);
    site.exec("BEGIN IMMEDIATE");
    await sleep(700);
    site.exec("COMMIT");
    const steps = step.mock.calls.length;
    await sleep(1_100);

    expect(step.mock.calls.length).toBeGreaterThan(steps + 2);
    expect(lines.join()).toContain("could not renew the lease");
    expect(lines.join()).toContain("could not write the heartbeat");
    expect(lines.join()).not.toContain("step failed");
    stop.abort();
    expect(await worker).toBe("stopped");
  } finally {
    file.close();
    site.close();
    rmSync(folder, { recursive: true });
  }
}, 10_000);
