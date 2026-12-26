import type { Logger } from "./logger";

/** Takes the present state of a problem and writes one line when it appears and one when it is gone. */
export function createProblemLog<Code extends string>(logger: Logger) {
  const open = new Set<string>();
  return (code: Code, subject: string, isOpen: boolean, details?: Record<string, unknown>) => {
    const key = `${code} ${subject}`;
    if (isOpen === open.has(key)) return;
    if (isOpen) {
      open.add(key);
      logger.error({ ...details, problem: code, subject }, "problem");
    } else {
      open.delete(key);
      logger.info({ problem: code, subject }, "problem is gone");
    }
  };
}
