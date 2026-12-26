import { expect, it } from "vitest";
import { createLogger } from "#/platform/logging/logger";
import { loadConfig, loadSecrets } from "./config";

it("fills in defaults, also for variables that are set but empty", () => {
  expect(loadConfig({ SQLITE_PATH: "app.sqlite", LOG_LEVEL: "" })).toEqual({
    sqlitePath: "app.sqlite",
    logLevel: "info",
    rpcUrl: "https://sepolia.base.org",
    maxFeePerGas: 1_000_000_000n,
  });
});

it("reads the gas price limit in gwei, also a fraction", () => {
  const load = (MAX_FEE_GWEI: string) => loadConfig({ SQLITE_PATH: "app.sqlite", MAX_FEE_GWEI });

  expect(load("2").maxFeePerGas).toBe(2_000_000_000n);
  expect(load("0.006").maxFeePerGas).toBe(6_000_000n);
  for (const wrong of ["0", "-1", "1,5", "1e3", "0.0000000001"]) {
    expect(() => load(wrong)).toThrow(/MAX_FEE_GWEI/);
  }
});

it("reads the Pyth key and refuses one that cannot be sent in a header", () => {
  const load = (PYTH_API_KEY: string) => loadConfig({ SQLITE_PATH: "app.sqlite", PYTH_API_KEY });

  expect(load(" key ").pythApiKey).toBe("key");
  expect(() => load("two words")).toThrow("PYTH_API_KEY: is not a key");
});

it("runs the series only with a last start that has a time zone", () => {
  const load = (ROUND_SERIES?: string, ROUND_SERIES_LAST_START?: string) =>
    loadConfig({ SQLITE_PATH: "app.sqlite", ROUND_SERIES, ROUND_SERIES_LAST_START }).series;

  expect(load("hour", "2026-12-27T10:00:00+07:00")).toEqual({ lastStart: 1_798_340_400n });
  expect(load(undefined, "2026-12-27T10:00:00+07:00")).toBeUndefined();
  expect(() => load("hour")).toThrow("ROUND_SERIES_LAST_START is not set");
  expect(() => load("hour", "2026-12-27T10:00:00")).toThrow("is not a time with a time zone");
  expect(() => load("day")).toThrow("ROUND_SERIES");
});

it("names every wrong variable at once without showing its value", () => {
  const load = () => loadConfig({ SQLITE_PATH: "", LOG_LEVEL: "pasted-key" });

  expect(load).toThrow(/SQLITE_PATH is not set.*LOG_LEVEL/);
  expect(load).not.toThrow(/pasted-key/);
});

it("collects the secrets that are set", () => {
  expect(loadSecrets({ RELAYER_PRIVATE_KEY: "0xabc123", PYTH_API_KEY: "" })).toEqual(["abc123"]);
});

const organizer = "a".repeat(64);
const relayer = "b".repeat(64);
const loadKeys = (ORGANIZER_PRIVATE_KEY?: string, RELAYER_PRIVATE_KEY?: string) => () =>
  loadConfig({ SQLITE_PATH: "app.sqlite", ORGANIZER_PRIVATE_KEY, RELAYER_PRIVATE_KEY });

it("takes the key of a person for the commands, but not one of the worker's", () => {
  const load = (HELPER_PRIVATE_KEY: string) =>
    loadConfig({
      SQLITE_PATH: "app.sqlite",
      ORGANIZER_PRIVATE_KEY: organizer,
      RELAYER_PRIVATE_KEY: relayer,
      HELPER_PRIVATE_KEY,
    });
  expect(load("c".repeat(64)).helperKey).toBe(`0x${"c".repeat(64)}`);
  expect(() => load(relayer)).toThrow("HELPER_PRIVATE_KEY must not be a key of the worker");
});

it("takes both wallet keys, with or without 0x, or neither", () => {
  expect(loadKeys(organizer, `0x${relayer}`)().walletKeys).toEqual({
    organizer: `0x${organizer}`,
    relayer: `0x${relayer}`,
  });
  expect(loadKeys("", "")().walletKeys).toBeUndefined();
});

it("refuses one key, the same key twice and a wrong key, and never shows them", () => {
  expect(loadKeys(organizer)).toThrow(/RELAYER_PRIVATE_KEY is not set/);
  expect(loadKeys(undefined, relayer)).toThrow(/ORGANIZER_PRIVATE_KEY is not set/);
  expect(loadKeys(organizer, `0x${organizer}`)).toThrow(/different wallets/);
  for (const wrong of ["abc123", "0".repeat(64), "f".repeat(64), `${relayer}ff`]) {
    expect(loadKeys(organizer, wrong)).toThrow(/RELAYER_PRIVATE_KEY: is not a private key/);
    expect(loadKeys(organizer, wrong)).not.toThrow(new RegExp(wrong));
  }
});

it("treats every variable named like a key as a secret", () => {
  expect(
    loadSecrets({ SOME_NEW_PRIVATE_KEY: "0Xabc123", BOT_TOKEN: "token-1", OTHER: "x" }),
  ).toEqual(["token-1", "abc123"]);
});

const key = "k3y%2FwithSlash";
it.each([
  ["path", `https://node.example/v2/${key}/`],
  ["query", `https://node.example/?key=${key}`],
  ["password", `https://user:${key}@node.example/`],
])("finds a key in the %s of the node's address, encoded and decoded", (_place, url) => {
  const secrets = loadSecrets({ BASE_SEPOLIA_RPC_URL: url });

  expect(secrets[0]).toBe(url);
  expect(secrets).toEqual(expect.arrayContaining([key, "k3y/withSlash"]));
  expect(secrets).not.toContain("v2");
});

it("finds a key in the host name and in a value that is not an address", () => {
  expect(loadSecrets({ BASE_SEPOLIA_RPC_URL: "https://my-key-1.node.example" })).toContain(
    "my-key-1",
  );
  expect(loadSecrets({ BASE_SEPOLIA_RPC_URL: "pasted-key" })).toEqual(["pasted-key"]);
});

it.each([
  ["https://node.example.com/?key=abcdefgh12+ijklmnop34", "abcdefgh12 ijklmnop34"],
  ["https://user:pa55@node.example.com/", "pa55"],
  ["https://node.example.com/v2/ab=cd=ef12", "/v2/ab=cd=ef12"],
  ["https://node.example.com/v2/ab=cd=ef12", "ab=cd=ef12"],
  ["https://ab12c.rpc.io:8545/", "ab12c.rpc.io"],
])("keeps every part of %s out of the log: %s", (url, part) => {
  let line = "";
  const secrets = loadSecrets({ BASE_SEPOLIA_RPC_URL: url });
  createLogger({ secrets, stream: { write: (text) => void (line = text) } }).info(
    { part, url },
    part,
  );

  expect(JSON.parse(line)).toMatchObject({ message: "[redacted]", part: "[redacted]" });
  expect(line).not.toContain(part);
  expect(secrets).not.toContain("https:");
});

it("leaves the public node readable", () => {
  expect(loadSecrets({ BASE_SEPOLIA_RPC_URL: "https://sepolia.base.org/" })).toEqual([]);
});
