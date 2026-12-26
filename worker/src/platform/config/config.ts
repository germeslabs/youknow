import { z } from "zod";

const configSchema = z.object({
  SQLITE_PATH: z.string(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

/** Never written to the log, whoever tries to. An address of a paid node contains its key. */
const secretVariables = [
  "BASE_SEPOLIA_RPC_URL",
  "PYTH_API_KEY",
  "ORGANIZER_PRIVATE_KEY",
  "RELAYER_PRIVATE_KEY",
];

export type WorkerConfig = {
  sqlitePath: string;
  logLevel: "debug" | "info" | "warn" | "error";
};

type Env = Record<string, string | undefined>;

/** Only this file reads `process.env`. The error names every wrong variable, but never shows a value. */
export function loadConfig(env: Env = process.env): WorkerConfig {
  // An empty line in an env file means "not set".
  const filled = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));
  const parsed = configSchema.safeParse(filled);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => {
      const name = String(issue.path[0]);
      return filled[name] === undefined ? `${name} is not set` : `${name}: ${issue.message}`;
    });
    throw new Error(`Wrong configuration. ${problems.join(". ")}`);
  }
  return { sqlitePath: parsed.data.SQLITE_PATH, logLevel: parsed.data.LOG_LEVEL };
}

export function loadSecrets(env: Env = process.env): string[] {
  return secretVariables.flatMap((name) => {
    const value = env[name]?.trim().replace(/^0x/, "");
    return value ? [value] : [];
  });
}
