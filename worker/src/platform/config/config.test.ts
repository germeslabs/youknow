import { expect, it } from "vitest";
import { loadConfig, loadSecrets } from "./config";

it("fills in defaults, also for variables that are set but empty", () => {
  expect(loadConfig({ SQLITE_PATH: "app.sqlite", LOG_LEVEL: "" })).toEqual({
    sqlitePath: "app.sqlite",
    logLevel: "info",
  });
});

it("names every wrong variable at once without showing its value", () => {
  const load = () => loadConfig({ SQLITE_PATH: "", LOG_LEVEL: "pasted-key" });

  expect(load).toThrow(/SQLITE_PATH is not set.*LOG_LEVEL/);
  expect(load).not.toThrow(/pasted-key/);
});

it("collects the secrets that are set", () => {
  expect(loadSecrets({ RELAYER_PRIVATE_KEY: "0xabc123", PYTH_API_KEY: "" })).toEqual(["abc123"]);
});

it("finds the key inside the address of a node, and leaves a public address readable", () => {
  const key = "0123456789abcdefXYZ";

  expect(loadSecrets({ BASE_SEPOLIA_RPC_URL: `https://node.example/v2/${key}/` })).toEqual([key]);
  expect(loadSecrets({ BASE_SEPOLIA_RPC_URL: `https://node.example/?key=${key}` })).toEqual([key]);
  expect(loadSecrets({ BASE_SEPOLIA_RPC_URL: "https://sepolia.base.org" })).toEqual([]);
});
