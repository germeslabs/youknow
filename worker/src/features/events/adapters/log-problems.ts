import type { Logger } from "#/platform/logging/logger";
import type { ReportProblemFn } from "../ports/problems";

/** One line when a problem appears and one when it is gone. */
export function createProblemLog(logger: Logger): ReportProblemFn {
  const open = new Set<string>();
  return (code, subject, isOpen) => {
    const key = `${code} ${subject}`;
    if (isOpen === open.has(key)) return;
    if (isOpen) {
      open.add(key);
      logger.error({ code, subject }, "problem");
    } else {
      open.delete(key);
      logger.info({ code, subject }, "problem is gone");
    }
  };
}
