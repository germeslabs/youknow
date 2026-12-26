import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { text } from "node:stream/consumers";

type Deployment = { chainId: number; market: string; usdc: string; priceSource: string };

const { deployments }: { deployments: Deployment[] } = JSON.parse(
  readFileSync(new URL("../../shared/src/deployments.json", import.meta.url), "utf8"),
);
/** The two getters that the worker reads at the start when it has no wallet keys. */
const GETTERS: Record<string, "usdc" | "priceSource"> = {
  "0x3e413bee": "usdc",
  "0x20531bc9": "priceSource",
};

/**
 * The built worker has the real deployments.json inside and checks its markets at the start. This node says that they
 * are all there, so a test of the start needs no network, whatever the file lists. It refuses every other question, and
 * the loops only log that. CI runs this file alone, with nothing installed: import only what Node itself has.
 */
export function startStubNode(port: number, host: string): Server {
  return createServer(async (request, response) => {
    const { id, method, params } = JSON.parse(await text(request));
    const result = answer(method, params?.[0]);
    const error = { code: -32601, message: "not in this test" };
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ jsonrpc: "2.0", id, ...(result ? { result } : { error }) }));
  }).listen(port, host);
}

function answer(method: string, call?: { to?: string; data?: string }): string | undefined {
  if (method === "eth_chainId") return `0x${(deployments[0]?.chainId ?? 84532).toString(16)}`;
  if (method === "eth_getCode") return "0x01";
  const market = deployments.find((deployment) => deployment.market === call?.to?.toLowerCase());
  const getter = GETTERS[call?.data ?? ""];
  if (method !== "eth_call" || !market || !getter) return undefined;
  return `0x${market[getter].slice(2).padStart(64, "0")}`;
}

if (import.meta.main) startStubNode(8545, "0.0.0.0");
