import pino, { type DestinationStream, type Logger as PinoLogger } from "pino";

/** Context first, message second. Pass errors as `{ err }` to keep the stack. */
export type Logger = Pick<PinoLogger, "debug" | "info" | "warn" | "error">;

/** One JSON object per line. `secrets` are cut out of every line, wherever they appear in it. */
export function createLogger(
  options: { level?: string; secrets?: string[]; stream?: DestinationStream } = {},
): Logger {
  const { level = "info", secrets = [], stream } = options;
  return pino(
    {
      level,
      base: null,
      messageKey: "message",
      timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
      formatters: { level: (label) => ({ level: label }) },
      hooks: {
        streamWrite: (line) =>
          secrets.reduce((text, secret) => text.replaceAll(secret, "[redacted]"), line),
      },
    },
    stream ?? pino.destination({ dest: 1, sync: true }),
  );
}
