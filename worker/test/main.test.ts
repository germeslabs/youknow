import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deployments, youKnowMarketAbis } from "@youknow/shared";
import { decodeFunctionData, encodeAbiParameters, type Hex } from "viem";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Runs the built file, the same one that goes into the image. */
const main = fileURLToPath(new URL("../dist/main.js", import.meta.url));
let folder: string;
let node: Server;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "youknow-worker-"));
  node = startNode();
  await once(node, "listening");
});
afterEach(() => {
  node.close();
  rmSync(folder, { recursive: true });
});

/**
 * The built file has the real deployments.json inside and checks its markets at the start. This node says that they are
 * all there, so the test needs no network, whatever the file lists. It refuses every other question, and the loops only
 * log that.
 */
function startNode() {
  const answer = (method: string, params: { to: Hex; data: Hex }[]): Hex | undefined => {
    if (method === "eth_chainId") {
      return `0x${(deployments.current?.chainId ?? 84532).toString(16)}`;
    }
    if (method === "eth_getCode") return "0x01";
    const call = params[0];
    const market = deployments.all.find((deployment) => deployment.market === call?.to);
    if (method !== "eth_call" || !call || !market) return undefined;
    const { functionName } = decodeFunctionData({
      abi: youKnowMarketAbis[market.abi],
      data: call.data,
    });
    if (functionName !== "usdc" && functionName !== "priceSource") return undefined;
    return encodeAbiParameters([{ type: "address" }], [market[functionName]]);
  };
  return createServer(async (request, response) => {
    const { id, method, params } = JSON.parse(await text(request));
    const result = answer(method, params ?? []);
    const error = { code: -32601, message: "not in this test" };
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ jsonrpc: "2.0", id, ...(result ? { result } : { error }) }));
  }).listen(0, "127.0.0.1");
}

function start(env: Record<string, string>) {
  // An empty working directory: the file must not need node_modules.
  const child = spawn(process.execPath, [main], { cwd: folder, env });
  const worker = { child, output: "" };
  child.stdout.on("data", (chunk) => (worker.output += chunk));
  child.stderr.on("data", (chunk) => (worker.output += chunk));
  const exitCode = new Promise((resolve) => child.once("close", resolve));
  return { ...worker, exitCode, read: () => worker.output };
}

it("starts and stops cleanly on SIGTERM", async () => {
  const { port } = node.address() as AddressInfo;
  const worker = start({
    SQLITE_PATH: "data/app.sqlite",
    BASE_SEPOLIA_RPC_URL: `http://127.0.0.1:${port}`,
  });
  await vi.waitFor(() => expect(worker.read()).toContain("worker started"), 5_000);

  worker.child.kill("SIGTERM");

  expect(await worker.exitCode).toBe(0);
  expect(worker.read()).toContain('"message":"stopped"');
});

it("exits with a clear message when a variable is missing", async () => {
  const worker = start({});

  expect(await worker.exitCode).toBe(1);
  expect(worker.read()).toContain("SQLITE_PATH is not set");
});

it("runs the commands from the built file and explains a mistake", async () => {
  const file = fileURLToPath(new URL("../dist/commands.js", import.meta.url));
  const run = async (...args: string[]) => {
    const child = spawn(process.execPath, [file, ...args], {
      cwd: folder,
      env: { SQLITE_PATH: "app.sqlite" },
    });
    let output = "";
    child.stderr.on("data", (chunk) => (output += chunk));
    const code = await new Promise((resolve) => child.once("close", resolve));
    return { code, output };
  };

  const unknown = await run("open");
  expect(unknown.code).toBe(1);
  expect(unknown.output).toContain("Usage:");
  const other = await run("request-round", "demo", "--market", `0x${"9".repeat(40)}`);
  expect(other.code).toBe(1);
  expect(other.output).toContain("is not in shared/src/deployments.json");
});
