import type { Deployment } from "@youknow/shared";
import { openDatabase, type SqliteDatabase } from "@youknow/shared/db";
import { keccak256, toHex } from "viem";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSqliteEventStore } from "#/features/events/adapters/sqlite-event-store";
import { createViemEventSource } from "#/features/events/adapters/viem-event-source";
import { createEventReader } from "#/features/events/usecases/create-event-reader";
import { checkDeployments } from "#/platform/chain/check-deployments";
import { createChainClient } from "#/platform/chain/client";
import { createLogger } from "#/platform/logging/logger";
import { CHAIN_ID, type LocalChain, organizer, relayer, startLocalChain } from "./local-chain";

const PRICE = 10_000_000n;
const COLLATERAL = 160_000_000n;
const ETH = keccak256(toHex("ETH"));
const SOL = keccak256(toHex("SOL"));
const NO_BENCHMARK = `0x${"0".repeat(64)}` as const;
const logger = createLogger({ stream: { write: () => {} } });

let local: LocalChain;
let db: SqliteDatabase;
let deployment: Deployment;

beforeEach(async () => {
  local = await startLocalChain();
  db = openDatabase();
  deployment = {
    chainId: CHAIN_ID,
    market: local.market.address.toLowerCase() as `0x${string}`,
    abi: 1,
    deployBlock: 1,
    usdc: local.usdc.address,
    priceSource: local.usdc.address,
  };
}, 20_000);
afterEach(async () => {
  db.close();
  await local.stop();
});

const createSource = () => createViemEventSource(createChainClient(local.url), logger);

/** A worker process: a new one knows only what is in the database and on the chain. */
const startReader = (source = createSource()) =>
  createEventReader({
    source,
    store: createSqliteEventStore(db),
    deployments: [deployment],
    reportProblem: () => {},
    onError: () => {},
    now: Date.now,
  });

async function send(
  contract: "market" | "usdc",
  functionName: string,
  args: unknown[],
  account = organizer,
) {
  const hash = await local.client.writeContract({
    ...local[contract],
    functionName,
    args,
    account,
  });
  const receipt = await local.client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${functionName} reverted`);
}

/** The organizer opens the round and sells in it, the relayer's wallet buys. */
async function openRound() {
  const start = (await local.client.getBlock()).timestamp + 3_600n;
  await send("market", "openRound", [start, 3_300n, [ETH, SOL], NO_BENCHMARK, 3_600n, 21_600n]);
  return start;
}
async function commit(commitHash: `0x${string}`) {
  await send("usdc", "mint", [organizer.address, COLLATERAL]);
  await send("usdc", "approve", [local.market.address, COLLATERAL]);
  await send("market", "commitForecast", [1n, commitHash, PRICE, COLLATERAL]);
}
async function buy() {
  await send("usdc", "mint", [relayer.address, PRICE]);
  await send("usdc", "approve", [local.market.address, PRICE], relayer);
  await send("market", "buyForecast", [1n], relayer);
}

const stored = () =>
  db
    .prepare(
      "SELECT name, round_id, entry_id, account, data FROM events ORDER BY block_number, log_index",
    )
    .all()
    .map(({ data, name, ...columns }) => ({
      ...columns,
      name,
      data: JSON.parse(String(data)),
    }));

it("stores a round, an entry and a purchase with their arguments", async () => {
  const start = await openRound();
  await commit(keccak256("0x01"));
  await buy();

  await checkDeployments(
    {
      client: createChainClient(local.url),
      logger,
      deployments: { current: deployment, all: [deployment] },
    },
    new AbortController().signal,
  );
  await startReader()();

  const seller = organizer.address.toLowerCase();
  const buyer = relayer.address.toLowerCase();
  expect(stored()).toEqual([
    {
      name: "RoundOpened",
      round_id: "1",
      entry_id: null,
      account: null,
      data: {
        roundId: "1",
        start: String(start),
        end: String(start + 3_300n),
        assets: [ETH, SOL],
        benchmark: NO_BENCHMARK,
        revealWindow: "3600",
        voidDelay: "21600",
      },
    },
    {
      name: "ForecastCommitted",
      round_id: "1",
      entry_id: "1",
      account: seller,
      data: {
        roundId: "1",
        entryId: "1",
        seller,
        commitHash: keccak256("0x01"),
        price: String(PRICE),
        collateral: String(COLLATERAL),
        maxCopies: "10",
      },
    },
    {
      name: "ForecastBought",
      round_id: "1",
      entry_id: "1",
      account: buyer,
      data: { roundId: "1", entryId: "1", buyer, price: String(PRICE), sold: "1" },
    },
  ]);
});

it("replaces the events of blocks that a reorganization removed", async () => {
  await openRound();
  const beforeCommit = await local.client.snapshot();
  await commit(keccak256("0x01"));
  await startReader()();

  await local.client.revert({ id: beforeCommit });
  await commit(keccak256("0x02"));
  await startReader()();

  expect(stored().map(({ name, data }) => [name, data.commitHash])).toEqual([
    ["RoundOpened", undefined],
    ["ForecastCommitted", keccak256("0x02")],
  ]);
});

it("continues after a restart in the middle of a long history, without gaps or repeats", async () => {
  await openRound();
  await local.client.mine({ blocks: 4_000 });
  await commit(keccak256("0x01"));
  const source = createSource();
  const getEvents = vi.fn(source.getEvents);
  const step = startReader({ ...source, getEvents });
  getEvents
    .mockImplementationOnce(source.getEvents)
    .mockImplementationOnce(source.getEvents)
    .mockRejectedValueOnce(new Error("killed"));
  await expect(step()).rejects.toThrow("No market could be read");
  expect(stored().map(({ name }) => name)).toEqual(["RoundOpened"]);
  expect(db.prepare("SELECT block_number FROM cursors").get()?.block_number).toBe(3_000);

  getEvents.mockClear();
  await startReader({ ...source, getEvents })();
  // Not from block 1: a start goes back 1,500 blocks from the cursor.
  expect(getEvents.mock.calls[0]?.[1]).toEqual({ from: 1_501, to: 3_000 });
  expect(stored().map(({ name }) => name)).toEqual(["RoundOpened", "ForecastCommitted"]);
});

it("refuses an address without a contract", async () => {
  const wrong = { ...deployment, market: relayer.address };
  await expect(
    checkDeployments(
      {
        client: createChainClient(local.url),
        logger,
        deployments: { current: wrong, all: [wrong] },
      },
      new AbortController().signal,
    ),
  ).rejects.toThrow("no contract");
});
