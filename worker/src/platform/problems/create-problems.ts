import type { SqliteDatabase } from "@youknow/shared/db";
import type { Logger } from "#/platform/logging/logger";
import { withLockTimeout } from "#/platform/sqlite/lock-timeout";

/**
 * A problem that nobody has reported for this long is over. Its cause may be gone without anyone noticing: a person has
 * settled the round, or the worker was restarted. Longer than any pause between two attempts of the same thing.
 */
const FORGOTTEN_AFTER_MS = 15 * 60_000;
/** The whole worker stands still while it waits for a locked database, the log has the problem anyway. */
const LOCK_TIMEOUT_MS = 250;

/**
 * What the worker cannot solve alone. Every open problem is a row in `worker_problems`, from which the site tells the
 * check on the host, and the log has a line when it appears and one when it is gone. Report as often as you like: only a
 * change is written. The subject can hold addresses, never a forecast, a salt or a signature.
 */
export function createProblems(deps: { db: SqliteDatabase; logger: Logger; now: () => number }) {
  const { db, logger, now } = deps;
  /** When each open problem was last reported, on a clock that stands still while the worker sees nothing. */
  const reportedAt = new Map<string, number>();
  let clock = 0;
  let lastLookAt = now();

  const isStored = db.prepare(
    "SELECT 1 FROM worker_problems WHERE code = ? AND subject = ? AND resolved_at IS NULL",
  );
  const open = db.prepare(
    `INSERT INTO worker_problems (code, subject, since) VALUES (?, ?, ?)
     ON CONFLICT (code, subject) DO UPDATE SET since = excluded.since, resolved_at = NULL`,
  );
  const resolve = db.prepare(
    "UPDATE worker_problems SET resolved_at = ? WHERE code = ? AND subject = ?",
  );
  const stored = db.prepare("SELECT code, subject FROM worker_problems WHERE resolved_at IS NULL");

  /** Takes the present state of a problem. */
  function set(
    code: string,
    subject: string,
    isOpen: boolean,
    details?: Record<string, unknown>,
  ): void {
    const key = keyOf(code, subject);
    if (isOpen) reportedAt.set(key, clock);
    else reportedAt.delete(key);
    try {
      if ((isStored.get(code, subject) !== undefined) === isOpen) return;
      withLockTimeout(db, LOCK_TIMEOUT_MS, () =>
        isOpen ? open.run(code, subject, now()) : resolve.run(now(), code, subject),
      );
    } catch (error) {
      // The work itself must go on. The log below still has the problem, and the next report tries again.
      logger.error({ err: error, problem: code, subject }, "could not store a problem");
    }
    if (isOpen) logger.error({ ...details, problem: code, subject }, "problem");
    else logger.info({ problem: code, subject }, "problem is gone");
  }

  return {
    set,
    report: (code: string, subject: string, details?: Record<string, unknown>) =>
      set(code, subject, true, details),
    clear: (code: string, subject: string) => set(code, subject, false),
    /**
     * Closes the problems that are not reported any more, also those of an earlier process. `isWorking`: whether the
     * loops complete their steps. While they do not, silence about a problem says nothing.
     */
    closeForgotten: (isWorking: boolean): void => {
      const time = now();
      if (isWorking) clock += Math.max(0, time - lastLookAt);
      lastLookAt = time;
      for (const row of stored.all()) {
        const [code, subject] = [String(row.code), String(row.subject)];
        const key = keyOf(code, subject);
        const seenAt = reportedAt.get(key) ?? clock;
        reportedAt.set(key, seenAt);
        if (clock - seenAt >= FORGOTTEN_AFTER_MS) set(code, subject, false);
      }
    },
  };
}

export type ProblemBook = ReturnType<typeof createProblems>;

function keyOf(code: string, subject: string): string {
  return `${code} ${subject}`;
}
