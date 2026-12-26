import pino, { type DestinationStream, type Logger as PinoLogger } from "pino";

/** Context first, message second. Pass errors as `{ err }` to keep the stack. */
export type Logger = Pick<PinoLogger, "debug" | "info" | "warn" | "error">;

/** One JSON object per line. `secrets` are cut out of every line, in upper or lower case. */
export function createLogger(
  options: { level?: string; secrets?: string[]; stream?: DestinationStream } = {},
): Logger {
  const { level = "info", secrets = [], stream } = options;
  const patterns = secrets.map((secret) => new RegExp(RegExp.escape(secret), "gi"));
  return pino(
    {
      level,
      base: null,
      messageKey: "message",
      timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
      formatters: { level: (label) => ({ level: label }) },
      hooks: {
        streamWrite: (line) =>
          patterns.reduce((text, pattern) => text.replace(pattern, "[redacted]"), line),
      },
    },
    stream ?? pino.destination({ dest: 1, sync: true }),
  );
}
