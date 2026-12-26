import { z } from "zod";

const configSchema = z.object({
  SQLITE_PATH: z.string(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

/** Never written to the log, whoever tries to. */
const secretVariables = ["PYTH_API_KEY", "ORGANIZER_PRIVATE_KEY", "RELAYER_PRIVATE_KEY"];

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
  const keys = secretVariables.map((name) => env[name]?.trim().replace(/^0x/, "") ?? "");
  return [...keys, ...secretsInUrl(env.BASE_SEPOLIA_RPC_URL?.trim() ?? "")].filter(Boolean);
}

/** A paid node has its key in the address. Libraries log parts of an address, so each part counts by itself. */
function secretsInUrl(value: string): string[] {
  if (!URL.canParse(value)) return [value];
  const url = new URL(value);
  const parts = [...url.pathname.split("/"), ...url.searchParams.values()];
  return [url.username, url.password, ...parts.filter((part) => part.length >= 16)];
}
