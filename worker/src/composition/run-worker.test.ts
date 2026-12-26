import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { openDatabase, type SqliteDatabase } from "@youknow/shared/db";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLogger } from "#/platform/logging/logger";
import {
  LEASE_MS,
  addMissingLoops,
  forgetOtherLoops,
  renewLease,
  takeLease,
} from "#/platform/sqlite/worker-status";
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

const stepAt = (name: string) =>
  db.prepare("SELECT updated_at AS time FROM worker_status WHERE name = ?").get(name)?.time;

const loop = (name: string, step = async () => {}) => ({ name, intervalMs: 1, step });

it("keeps the other loops running when one fails, and records only completed steps", async () => {
  const stop = new AbortController();
  let time = 1_000_000;
  const healthy = vi.fn(async () => {});
  const failing = vi.fn(async () => {
    throw new Error("node is down");
  });
  const loops = [loop("failing", failing), loop("healthy", healthy)];
  const worker = runWorker({ db, logger, loops, timing, now: () => time++ }, stop.signal);
  // Every loop has a row from the start, so that one that never completes a step is missed.
  const startedAt = stepAt("failing");
  expect(rows()).toEqual(["failing", "healthy", "lease"]);

  await vi.waitFor(() => expect(failing.mock.calls.length).toBeGreaterThan(1));
  await vi.waitFor(() => expect(healthy.mock.calls.length).toBeGreaterThan(3));
  expect(stepAt("failing")).toBe(startedAt);
  expect(stepAt("healthy")).toBeGreaterThan(Number(startedAt));

  stop.abort();
  expect(await worker).toBe("stopped");
  expect(rows()).toEqual(["failing", "healthy"]);
});

it("deletes the rows of loops that do not run, so that they do not look like hanging ones", async () => {
  db.exec("INSERT INTO worker_status (name, updated_at) VALUES ('relayer', 1)");
  const stop = new AbortController();
  const worker = runWorker({ db, logger, loops: [loop("events")], timing }, stop.signal);

  await vi.waitFor(() => expect(rows()).toEqual(["events", "lease"]));
  stop.abort();
  await worker;
});

it("keeps the old time of a loop, so that a worker that crashes again and again looks silent", async () => {
  addMissingLoops(db, ["hanging"], 1);
  const stop = new AbortController();
  const step = vi.fn(() => new Promise<void>(() => {}));
  const worker = runWorker(
    { db, logger, loops: [loop("hanging", step)], timing: { ...timing, stopTimeoutMs: 10 } },
    stop.signal,
  );
  await vi.waitFor(() => expect(step).toHaveBeenCalled());
  stop.abort();
  await worker;
  expect(stepAt("hanging")).toBe(1);
});

it("does not write the row of a loop again after the next worker has deleted it", async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const step = vi.fn(() => promise);
  const slow = { ...timing, leaseRenewMs: 60_000 };
  const stop = new AbortController();
  const worker = runWorker(
    { db, logger, loops: [loop("relayer", step)], timing: slow },
    stop.signal,
  );
  await vi.waitFor(() => expect(step).toHaveBeenCalled());

  // This worker has not noticed yet that another one took over, without a relayer loop.
  takeLease(db, "other", Date.now() + LEASE_MS);
  forgetOtherLoops(db, ["events"]);
  resolve();
  await vi.waitFor(() => expect(step.mock.calls.length).toBeGreaterThan(1));

  expect(rows()).toEqual(["lease"]);
  stop.abort();
  await worker;
  expect(rows()).toEqual(["lease"]);
});

it("holds the lease until the step in flight has finished", async () => {
  const stop = new AbortController();
  const { promise, resolve } = Promise.withResolvers<void>();
  const step = vi.fn(() => promise);
  const worker = runWorker({ db, logger, loops: [loop("slow", step)], timing }, stop.signal);
  await vi.waitFor(() => expect(step).toHaveBeenCalled());

  stop.abort();
  await new Promise((done) => setTimeout(done, 20));
  expect(rows()).toEqual(["lease", "slow"]);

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
  expect(rows()).toEqual(["hanging"]);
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

/** Another process that writes to the database. In a thread of its own: SQLite stops the worker's while it waits. */
async function lockDatabase(path: string) {
  const site = new Worker(
    `const { parentPort, workerData } = require("node:worker_threads");
     const db = new (require("node:sqlite").DatabaseSync)(workerData, { timeout: 5_000 });
     db.exec("BEGIN IMMEDIATE");
     parentPort.once("message", () => {
       const releasedAt = Date.now();
       db.exec("COMMIT");
       db.close();
       parentPort.postMessage(releasedAt);
     });
     parentPort.postMessage("locked");`,
    { eval: true, workerData: path },
  );
  await once(site, "message");
  return {
    release: async (): Promise<number> => {
      const released = once(site, "message");
      site.postMessage("release");
      return (await released)[0];
    },
    stop: () => site.terminate(),
  };
}

it("renews the lease soon after the site locked the database, and fails no step", async () => {
  const folder = mkdtempSync(join(tmpdir(), "youknow-lock-"));
  const path = join(folder, "app.sqlite");
  const file = openDatabase(path);
  const lines: string[] = [];
  const log = createLogger({ stream: { write: (line: string) => void lines.push(line) } });
  const stop = new AbortController();
  const step = vi.fn(async () => {});
  const renewedAt = () =>
    Number(
      file.prepare("SELECT updated_at FROM worker_status WHERE name = 'lease'").get()?.updated_at,
    );
  const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 20 });
  let site: Awaited<ReturnType<typeof lockDatabase>> | undefined;
  try {
    const leaseRenewMs = 2_000;
    const worker = runWorker(
      {
        db: file,
        logger: log,
        loops: [{ name: "events", intervalMs: 50, step }],
        timing: { leaseRenewMs, leaseRetryMs: 10 },
      },
      stop.signal,
    );
    await waitFor(() => expect(step).toHaveBeenCalled());
    site = await lockDatabase(path);
    await waitFor(() => {
      expect(lines.join()).toContain("could not renew the lease");
      expect(lines.join()).toContain("could not write the heartbeat");
    });

    const releasedAt = await site.release();
    await waitFor(() => expect(renewedAt()).toBeGreaterThanOrEqual(releasedAt));
    // Not after the usual pause: a longer lock would then cost the lease.
    expect(renewedAt() - releasedAt).toBeLessThan(leaseRenewMs / 2);
    expect(lines.join()).not.toContain("step failed");
    stop.abort();
    expect(await worker).toBe("stopped");
  } finally {
    stop.abort();
    await site?.stop();
    file.close();
    rmSync(folder, { recursive: true });
  }
}, 20_000);
