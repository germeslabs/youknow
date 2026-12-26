import { z } from "zod";

/** 32 bytes in hexadecimal, from 1 to the order of the secp256k1 curve minus 1. */
const privateKeySchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(0x)?[0-9a-f]{64}$/, "is not a private key")
  .transform((value) => `0x${value.replace(/^0x/, "")}` as const)
  .refine((key) => BigInt(key) > 0n && BigInt(key) < CURVE_ORDER, "is not a private key");

const CURVE_ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

const WEI_IN_GWEI = 10 ** 9;

/** Gwei with up to 9 digits after the point, as wei. */
const feeSchema = z
  .string()
  .trim()
  .regex(/^\d{1,6}(\.\d{1,9})?$/, "is not a number of gwei")
  .transform((value) => BigInt(Math.round(Number(value) * WEI_IN_GWEI)))
  .refine((fee) => fee > 0n, "must be above zero");

const configSchema = z.object({
  SQLITE_PATH: z.string(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  BASE_SEPOLIA_RPC_URL: z.url({ protocol: /^https?$/ }).default("https://sepolia.base.org"),
  ORGANIZER_PRIVATE_KEY: privateKeySchema.optional(),
  RELAYER_PRIVATE_KEY: privateKeySchema.optional(),
  HELPER_PRIVATE_KEY: privateKeySchema.optional(),
  PYTH_API_KEY: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]+$/, "is not a key")
    .optional(),
  ROUND_SERIES: z.enum(["off", "hour"]).default("off"),
  ROUND_SERIES_LAST_START: z.iso
    .datetime({ offset: true, error: "is not a time with a time zone" })
    .transform((value) => BigInt(Math.floor(Date.parse(value) / 1000)))
    .optional(),
  MAX_FEE_GWEI: feeSchema.default(1_000_000_000n),
});

/** Every variable with such a name is a secret, so a new key cannot be forgotten here. */
const secretName = /_(PRIVATE_KEY|API_KEY|TOKEN)$/;

/** The only node address that may appear in the log. */
const publicNode = /^https:\/\/sepolia\.base\.org\/?$/;

export type PrivateKey = `0x${string}`;

export type WorkerConfig = {
  sqlitePath: string;
  logLevel: "debug" | "info" | "warn" | "error";
  /** May have a key inside, so never log it. */
  rpcUrl: string;
  /** The highest price of gas that the worker may offer, in wei. */
  maxFeePerGas: bigint;
  /** Not set: the worker gets no prices, and rounds cannot be settled. */
  pythApiKey?: string;
  /** Not set: the worker opens no rounds by itself. `lastStart` is in seconds since 1970. */
  series?: { lastStart: bigint };
  /** The wallet of a person, for the commands `settle` and `reveal`. The worker itself never uses it. */
  helperKey?: PrivateKey;
  /** Not set: the worker sends no transactions. */
  walletKeys?: { organizer: PrivateKey; relayer: PrivateKey };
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
  const { ORGANIZER_PRIVATE_KEY: organizer, RELAYER_PRIVATE_KEY: relayer } = parsed.data;
  if (Boolean(organizer) !== Boolean(relayer)) {
    const missing = organizer ? "RELAYER_PRIVATE_KEY" : "ORGANIZER_PRIVATE_KEY";
    throw new Error(`Wrong configuration. ${missing} is not set. Set both wallet keys or neither`);
  }
  if (organizer && organizer === relayer) {
    throw new Error("Wrong configuration. The organizer and the relayer must be different wallets");
  }
  const { HELPER_PRIVATE_KEY: helper } = parsed.data;
  if (helper && (helper === organizer || helper === relayer)) {
    throw new Error("Wrong configuration. HELPER_PRIVATE_KEY must not be a key of the worker");
  }
  const { ROUND_SERIES: series, ROUND_SERIES_LAST_START: lastStart } = parsed.data;
  if (series === "hour" && lastStart === undefined) {
    throw new Error(
      "Wrong configuration. ROUND_SERIES_LAST_START is not set, and the series is on",
    );
  }
  return {
    sqlitePath: parsed.data.SQLITE_PATH,
    logLevel: parsed.data.LOG_LEVEL,
    rpcUrl: parsed.data.BASE_SEPOLIA_RPC_URL,
    maxFeePerGas: parsed.data.MAX_FEE_GWEI,
    ...(parsed.data.PYTH_API_KEY ? { pythApiKey: parsed.data.PYTH_API_KEY } : {}),
    ...(series === "hour" && lastStart !== undefined ? { series: { lastStart } } : {}),
    ...(helper ? { helperKey: helper } : {}),
    ...(organizer && relayer ? { walletKeys: { organizer, relayer } } : {}),
  };
}

/** Values that are never written to the log, whoever tries to. The longest first, so that a part does not hide the whole. */
export function loadSecrets(env: Env = process.env): string[] {
  const keys = Object.entries(env)
    .filter(([name]) => secretName.test(name))
    .map(([, value]) => value?.trim().replace(/^0x/i, "") ?? "");
  const secrets = [...keys, ...secretsInUrl(env.BASE_SEPOLIA_RPC_URL?.trim() ?? "")].filter(
    Boolean,
  );
  // Inside a line of JSON a quote or a backslash looks different.
  const written = secrets.flatMap((secret) => [secret, JSON.stringify(secret).slice(1, -1)]);
  return [...new Set(written)].toSorted((a, b) => b.length - a.length);
}

/** Pieces of an address shorter than this, such as `v2`, are not keys. Cutting them out would spoil the rest of the log. */
const SHORTEST_PIECE = 6;

/**
 * A paid node has its key somewhere in the address: in the path, the query, the host name or the password. Libraries log
 * the address whole or in parts, encoded or not, so every part counts by itself.
 */
function secretsInUrl(value: string): string[] {
  if (publicNode.test(value)) return [];
  const pieces = value.split(/[/?#&=@]+/).concat(value.split(/[/?#&=@:.]+/));
  if (!URL.canParse(value)) return bothForms([value, ...pieces.filter(isLong)]);

  const url = new URL(value);
  const { href, host, hostname, pathname, search, username, password } = url;
  // Whatever stands in these places can be a key, however short it is.
  const always = [username, password, ...url.searchParams.values()];
  const parts = [href, host, hostname, pathname, search, ...pathname.split("/"), ...pieces];
  return bothForms([
    value,
    ...always,
    ...parts.filter((part) => isLong(part) && part !== url.protocol),
  ]);
}

const isLong = (part: string) => part.length >= SHORTEST_PIECE;
const bothForms = (parts: string[]) => parts.flatMap((part) => [part, decoded(part)]);

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
