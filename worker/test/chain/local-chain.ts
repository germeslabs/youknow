import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type Abi,
  createTestClient,
  defineChain,
  type Hex,
  http,
  publicActions,
  walletActions,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { MULTICALL } from "#/platform/chain/read-rounds";

export const CHAIN_ID = 84532;

/** Anvil's public test keys. They hold test ETH on every local node and nothing anywhere else. */
const anvilKey = (index: 0 | 1) =>
  (
    [
      "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
      "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
    ] as const
  )[index];

export const organizer = privateKeyToAccount(anvilKey(0));
export const relayer = privateKeyToAccount(anvilKey(1));

/** Base's price of publishing data. This code always answers 100000 wei. */
const gasPriceOracle = {
  address: "0x420000000000000000000000000000000000000F",
  bytecode: "0x620186a05f5260205ff3",
} as const;

/** Starts Anvil and deploys the market with a test token. Needs Foundry and `forge build` in `contracts/`. */
export async function startLocalChain() {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const anvil = spawn(
    "anvil",
    ["--port", String(port), "--chain-id", String(CHAIN_ID), "--silent"],
    {
      stdio: "ignore",
    },
  );
  const failed = new Promise<never>((_, reject) => {
    anvil.once("error", () => reject(new Error("anvil is not installed, see worker/README.md")));
    anvil.once("exit", (code) => reject(new Error(`anvil stopped with code ${code}`)));
  });
  failed.catch(() => {});

  const chain = defineChain({
    id: CHAIN_ID,
    name: "Anvil",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [url] } },
  });
  const client = createTestClient({
    mode: "anvil",
    chain,
    account: organizer,
    transport: http(url, { retryCount: 0 }),
    pollingInterval: 50,
    cacheTime: 0,
  })
    .extend(publicActions)
    .extend(walletActions);

  const ready = async () => {
    while (!(await client.getChainId().catch(() => undefined))) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  await Promise.race([ready(), failed]);
  await client.setCode(gasPriceOracle);
  const multicall = await client.call({ data: await multicallBytecode() });
  await client.setCode({ address: MULTICALL, bytecode: multicall.data ?? "0x" });

  async function deploy(name: string, args: unknown[] = []) {
    const { abi, bytecode } = artifact(name);
    const hash = await client.deployContract({ abi, bytecode, args });
    const { contractAddress } = await client.waitForTransactionReceipt({ hash });
    if (!contractAddress) throw new Error(`${name} was not deployed`);
    return { abi, address: contractAddress };
  }
  const usdc = await deploy("MockUSDC");
  // The price source is only stored at deployment. Any contract address will do until settlement.
  const market = await deploy("YouKnowMarket", [usdc.address, usdc.address, relayer.address]);

  return {
    url,
    client,
    usdc,
    market,
    stop: async () => {
      if (anvil.exitCode !== null || anvil.signalCode !== null) return;
      const stopped = new Promise((resolve) => anvil.once("exit", resolve));
      anvil.kill();
      await stopped;
    },
  };
}

export type LocalChain = Awaited<ReturnType<typeof startLocalChain>>;

function artifact(name: string): { abi: Abi; bytecode: Hex } {
  const file = new URL(`../../../contracts/out/${name}.sol/${name}.json`, import.meta.url);
  if (!existsSync(file)) throw new Error("run `forge build` in contracts/ first");
  const { abi, bytecode } = JSON.parse(readFileSync(file, "utf8"));
  return { abi, bytecode: bytecode.object };
}

/** viem has the code of Multicall3 and does not export it. Running the deployment code returns the code of the contract. */
async function multicallBytecode(): Promise<Hex> {
  const entry = createRequire(import.meta.url).resolve("viem");
  const file = pathToFileURL(join(entry, "../../_esm/constants/contracts.js")).href;
  const { multicall3Bytecode } = await import(/* @vite-ignore */ file);
  return multicall3Bytecode;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => resolve(typeof address === "object" && address ? address.port : 0));
    });
  });
}
