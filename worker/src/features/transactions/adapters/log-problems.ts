import type { Logger } from "#/platform/logging/logger";
import type { Problems } from "../ports/problems";

/** Problems go to the log until the worker has a table for them. */
export function createLogProblems(logger: Logger): Problems {
  const open = new Set<string>();
  return {
    report: (code, subject, details) => {
      const id = `${code} ${subject}`;
      if (open.has(id)) return;
      open.add(id);
      logger.error({ ...details, problem: code, subject }, "problem");
    },
    clear: (code, subject) => {
      if (open.delete(`${code} ${subject}`)) {
        logger.info({ problem: code, subject }, "problem is gone");
      }
    },
  };
}
