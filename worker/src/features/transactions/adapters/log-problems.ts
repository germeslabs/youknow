import type { Logger } from "#/platform/logging/logger";

/** Problems go to the log until the worker has a table for them. */
export function createLogProblems<Code extends string>(
  logger: Logger,
): {
  report: (code: Code, subject: string, details?: Record<string, unknown>) => void;
  clear: (code: Code, subject: string) => void;
} {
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
