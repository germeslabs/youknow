import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { createLoops } from "#/composition/loops";
import { runWorker } from "#/composition/run-worker";
import { createChainClient } from "#/platform/chain/client";
import { createLogger } from "#/platform/logging/logger";
import { CHAIN_ID, organizer, relayer, startLocalChain } from "./local-chain";

/**
 * A local node with the contracts and the real worker on top, for the chain tests of the site: `app/test/chain/`. The site
 * must not import the worker, so it starts this file as a process and gets the addresses in a message. Any message back
 * stops the worker, but not the node. Everything stops when that process disconnects.
 */
const stop = new AbortController();
const disconnected = new Promise<void>((resolve) => process.once("disconnect", resolve));
process.once("message", () => stop.abort());
process.once("disconnect", () => stop.abort());

const [, , sqlitePath] = process.argv;
if (!sqlitePath) throw new Error("the first argument is the path of the database");

const local = await startLocalChain();
const market: Deployment = {
  chainId: CHAIN_ID,
  market: lowercase(local.market.address),
  abi: 1,
  deployBlock: 1,
  usdc: lowercase(local.usdc.address),
  priceSource: lowercase(local.priceSource.address),
};
const logger = createLogger();
const db = openDatabase(sqlitePath);
const loops = createLoops({
  db,
  client: createChainClient(local.url),
  logger,
  deployments: [market],
  current: market,
  configured: [market],
  // Without a key the worker reports a problem. It asks no price server here: the loop of the prices is left out below.
  pythApiKey: "not used",
  sending: { accounts: { organizer, relayer }, market, maxFeePerGas: 100n * 10n ** 9n },
});

// Anvil makes a block only for a transaction, and the worker waits for the blocks after it.
const mining = setInterval(() => void local.client.mine({ blocks: 1 }).catch(() => {}), 1_000);
try {
  process.send?.({ url: local.url, organizer: organizer.address, deployment: market });
  const fast = loops
    .filter(({ name }) => name !== "prices")
    .map((loop) => ({ ...loop, intervalMs: 200 }));
  await runWorker({ db, logger, loops: fast }, stop.signal);
  if (process.connected) process.send?.("worker stopped");
  await disconnected;
} finally {
  clearInterval(mining);
  db.close();
  await local.stop();
}

function lowercase(address: string) {
  return address.toLowerCase() as `0x${string}`;
}
