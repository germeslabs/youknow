import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { SqliteDatabase } from "@youknow/shared/db";
import type { Logger } from "#/platform/logging/logger";
import { startLoop } from "#/platform/runtime/loop";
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
  /** The pause after a failed attempt to take or to renew the lease. */
  leaseRetryMs: 1_000,
  leaseRenewMs: 5_000,
  /**
   * No step starts on an older lease. A step that is already running can still outlive it: another worker may take the
   * lease after LEASE_MS, and a step may take 25 seconds.
   */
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
    maxPauseMs: timing.leaseRetryMs,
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
        if (!leaseIsUsable()) return undefined;
        const result = await step(context);
        // The step is done. Without this the loop would slow down and repeat it because of the heartbeat.
        try {
          saveStep(db, holder, name, now());
        } catch (error) {
          logger.warn({ err: error, loop: name }, "could not write the heartbeat");
        }
        return result;
      },
      onError: (error) => logger.error({ err: error, loop: name }, "step failed"),
    }),
  );
  logger.info({ loops: names }, "worker started");

  await aborted(AbortSignal.any([signal, leaseLost.signal]));
  if (leaseLost.signal.aborted) logger.error("lost the lease, stopping");
  else logger.info("stopping, waiting for the steps in flight");

  // While this worker has the lease, it is still being renewed here, so the next worker waits for these steps. After a lost
  // lease the next one may already be running.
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
