import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterEach, describe, expect, it } from "vitest";
import { errorTexts } from "../../src/contracts/public";
import { firstPage, roundAnswer, roundReference, rules, secondPage } from "./fake-market";

/** These tests start the built server, `dist/agent.js`, the way an agent client does. */
const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const args = ["--import", path("./fake-network.ts"), path("../../dist/agent.js")];

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function connect(mode: "legacy" | "auto" = "auto") {
  const client = new Client({ name: "test", version: "1" }, { versionNegotiation: { mode } });
  await client.connect(
    // An empty environment: the server needs no home folder, no keychain and no variables.
    new StdioClientTransport({ command: process.execPath, args, env: {}, stderr: "ignore" }),
  );
  cleanups.push(() => client.close());
  return client;
}

describe.each([
  ["legacy", "2025-11-25"],
  ["auto", "2026-07-28"],
] as const)("a client in %s mode", (mode, version) => {
  it("sees exactly the public tools and reads the market", async () => {
    const client = await connect(mode);
    expect(client.getNegotiatedProtocolVersion()).toBe(version);

    // The fake market also has get_account and prepare_buy.
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual(["get_rules", "list_rounds", "get_round"]);
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      expect(tool.outputSchema, tool.name).toBeDefined();
    }

    const read = async (name: string, input: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: input });
      expect(result.isError).toBeFalsy();
      const [content] = result.content;
      expect(content?.type === "text" && JSON.parse(content.text)).toEqual(
        result.structuredContent,
      );
      return result.structuredContent;
    };
    expect(await read("get_rules")).toEqual(rules);
    expect(await read("list_rounds", { phase: "open", asset: "ETH" })).toEqual(firstPage);
    expect(await read("list_rounds", { cursor: firstPage.nextCursor })).toEqual(secondPage);
    expect(await read("get_round", { round: roundReference })).toEqual(roundAnswer);
  });
});

it("tells the agent only about tools it has here", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const texts = [client.getInstructions() ?? "", JSON.stringify(tools)].join(" ");
  // Names of tools are the only words with these beginnings and an underscore.
  const named = texts.match(/\b(?:get|list|prepare|setup|buy|open|sign)_[a-z_]+/g) ?? [];
  expect(new Set(named)).toEqual(new Set(tools.map(({ name }) => name)));
});

it("refuses in our own words", async () => {
  const client = await connect();
  const round = roundReference.replace(/7$/, "999");
  const result = await client.callTool({ name: "get_round", arguments: { round } });

  expect(result).toMatchObject({ isError: true });
  expect(result.structuredContent).toBeUndefined();
  expect(result.content).toEqual([
    {
      type: "text",
      text: JSON.stringify({ error: { code: "not_found", message: errorTexts.not_found } }),
    },
  ]);
});

it.each([
  ["list_rounds", { url: "https://example.com" }],
  ["list_rounds", { phase: "soon" }],
  ["list_rounds", { cursor: "2" }],
  ["get_round", {}],
  ["get_round", { round: "7" }],
  ["get_rules", { path: "/etc/passwd" }],
])("refuses wrong arguments of %s: %j", async (name, input) => {
  const client = await connect();
  const result = await client.callTool({ name, arguments: input });
  expect(result.isError).toBe(true);
});

it.each(["get_account", "prepare_buy", "prepare_commit", "get_forecast"])(
  "does not pass %s on to the market",
  async (name) => {
    const client = await connect();
    await expect(client.callTool({ name, arguments: {} })).rejects.toThrow(/not found/i);
  },
);

describe("the process", () => {
  const start = (env: NodeJS.ProcessEnv = {}): ChildProcessWithoutNullStreams => {
    const child = spawn(process.execPath, args, { env });
    cleanups.push(() => child.kill("SIGKILL"));
    return child;
  };
  const message = (id: number, method: string, params: object) =>
    `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`;
  const initialize = message(1, "initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  });

  it("writes only MCP messages to stdout, also after a broken message", async () => {
    const child = start();
    let output = "";
    let log = "";
    child.stderr.on("data", (chunk) => (log += chunk));
    const answered = new Promise<void>((resolve) => {
      child.stdout.on("data", (chunk) => {
        output += chunk;
        if (output.includes('"id":3')) resolve();
      });
    });
    child.stdin.write(initialize);
    child.stdin.write("this is not JSON and has a secret-marker\n");
    child.stdin.write(message(2, "tools/list", {}));
    child.stdin.write(message(3, "tools/call", { name: "get_rules", arguments: {} }));
    await answered;
    child.stdin.end();
    expect(await once(child, "exit")).toEqual([0, null]);

    const lines = output.trimEnd().split("\n");
    for (const line of lines) expect(JSON.parse(line)).toMatchObject({ jsonrpc: "2.0" });
    expect(log).toContain('"tool":"get_rules","outcome":"ok"');
    expect(log).not.toContain("secret-marker");
  });

  it("ends when stdin closes, also during a call", async () => {
    const child = start({ FAKE_MARKET: "silent" });
    const asked = once(child.stderr, "data");
    child.stdin.write(initialize);
    child.stdin.write(message(2, "tools/call", { name: "get_rules", arguments: {} }));
    await asked;
    const startedAt = performance.now();
    child.stdin.end();
    expect(await once(child, "exit")).toEqual([0, null]);
    // Far below the limit of a call, 20 seconds.
    expect(performance.now() - startedAt).toBeLessThan(3000);
  });
});
