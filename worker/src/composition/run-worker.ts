import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { SqliteDatabase } from "@youknow/shared/db";
import type { Logger } from "#/platform/logging/logger";
import { startLoop } from "#/platform/runtime/loop";
import { inTransaction } from "#/platform/sqlite/transaction";
import {
  addMissingLoops,
  forgetOtherLoops,
  holdsLease,
  releaseLease,
  renewLease,
  saveStep,
  takeLease,
} from "#/platform/sqlite/worker-status";
import type { LoopDefinition } from "./loops";

/** `stopped`: asked to stop, and every step has finished. The other two are failures. */
export type WorkerResult = "stopped" | "lease lost" | "stop timed out";

const defaultTiming = {
  leaseRetryMs: 1_000,
  leaseRenewMs: 5_000,
  /** No step starts on an older lease. Shorter than LEASE_MS, so this worker stops before another one starts. */
  leaseUsableMs: 25_000,
  /** Compose kills the container after 40 seconds. The rest is for waiting on database locks. */
  stopTimeoutMs: 25_000,
};

/** Waits until no other worker is running, then runs the loops until `signal` or until the lease is lost. */
export async function runWorker(
  deps: {
    db: SqliteDatabase;
    logger: Logger;
    loops: LoopDefinition[];
    now?: () => number;
    timing?: Partial<typeof defaultTiming>;
  },
  signal: AbortSignal,
): Promise<WorkerResult> {
  const { db, logger, loops, now = Date.now } = deps;
  const timing = { ...defaultTiming, ...deps.timing };
  const holder = randomUUID();

  for (let attempt = 0; !signal.aborted && !takeLease(db, holder, now()); attempt++) {
    if (attempt === 0) logger.warn("another worker holds the lease, waiting");
    await sleep(timing.leaseRetryMs, undefined, { signal }).catch(() => {});
  }
  // A failure here must not hide the result: the lease just runs out by itself.
  const release = () => {
    try {
      releaseLease(db, holder);
    } catch (error) {
      logger.warn({ err: error }, "could not release the lease");
    }
  };
  if (signal.aborted) {
    release();
    return "stopped";
  }

  const names = loops.map((loop) => loop.name);
  forgetOtherLoops(db, names);
  addMissingLoops(db, names, now());

  const leaseLost = new AbortController();
  let renewedAt = now();
  const leaseIsUsable = () => {
    if (now() - renewedAt >= timing.leaseUsableMs) leaseLost.abort();
    return !leaseLost.signal.aborted;
  };
  const lease = startLoop({
    intervalMs: timing.leaseRenewMs,
    maxPauseMs: timing.leaseRenewMs,
    step: async () => {
      const time = now();
      if (renewLease(db, holder, time)) renewedAt = time;
      else leaseLost.abort();
    },
    onError: (error) => {
      logger.error({ err: error }, "could not renew the lease");
      leaseIsUsable();
    },
  });

  const context = { holdsLease: () => holdsLease(db, holder) };
  const running = loops.map(({ name, intervalMs, step }) =>
    startLoop({
      intervalMs,
      step: async () => {
        if (!leaseIsUsable()) return;
        await step(context);
        // A step can outlive the lease. The next worker may not run this loop, and would then never touch the row again.
        inTransaction(db, () => {
          if (holdsLease(db, holder)) saveStep(db, name, now());
        });
      },
      onError: (error) => logger.error({ err: error, loop: name }, "step failed"),
    }),
  );
  logger.info({ loops: names }, "worker started");

  await aborted(AbortSignal.any([signal, leaseLost.signal]));
  if (leaseLost.signal.aborted) logger.error("lost the lease, stopping");
  else logger.info("stopping, waiting for the steps in flight");

  // The lease is still being renewed here, so the next worker cannot start before these steps have finished.
  const timeout = new AbortController();
  const finished = await Promise.race([
    Promise.all(running.map((loop) => loop.stop())).then(() => true),
    sleep(timing.stopTimeoutMs, false, { signal: timeout.signal }).catch(() => false),
  ]);
  timeout.abort();
  await lease.stop();
  release();

  if (leaseLost.signal.aborted) return "lease lost";
  return finished ? "stopped" : "stop timed out";
}

function aborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", () => resolve(), { once: true });
  });
}
