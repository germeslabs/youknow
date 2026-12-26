import { type Deployment, roundTemplates } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createLoops } from "#/composition/loops";
import { createSqlitePriceStore } from "#/features/prices/adapters/sqlite-price-store";
import { checkDeployments } from "#/platform/chain/check-deployments";
import { createChainClient } from "#/platform/chain/client";
import { createRoundReader } from "#/platform/chain/read-rounds";
import { createLogger } from "#/platform/logging/logger";
import { CHAIN_ID, type LocalChain, organizer, relayer, startLocalChain } from "./local-chain";

let local: LocalChain;
let deployment: Deployment;
beforeEach(async () => {
  local = await startLocalChain();
  deployment = {
    chainId: CHAIN_ID,
    market: local.market.address,
    abi: 1,
    deployBlock: 1,
    usdc: local.usdc.address,
    priceSource: local.priceSource.address,
  };
}, 20_000);
afterEach(() => local.stop());

it("reads every round in one request, as it was at the given block", async () => {
  const { client, market } = local;
  const reader = createRoundReader(createChainClient(local.url));
  const feeds = [`0x${"1".repeat(64)}`, `0x${"2".repeat(64)}`] as const;
  const zero = `0x${"0".repeat(64)}` as const;

  const before = await reader.latestBlock();
  const start = before.time + 3_600n;
  for (const at of [start, start + 3_600n]) {
    const hash = await client.writeContract({
      ...market,
      functionName: "openRound",
      args: [at, 3_300n, feeds, zero, 3_600n, 21_600n],
    });
    await client.waitForTransactionReceipt({ hash });
  }

  expect(await reader.roundCount(deployment, before.number)).toBe(0n);
  const { number } = await reader.latestBlock();
  expect(await reader.roundCount(deployment, number)).toBe(2n);
  const rounds = await reader.rounds(deployment, [1n, 2n], number);
  expect(rounds.map((round) => round.id)).toEqual([1n, 2n]);
  expect(rounds[1]).toMatchObject({
    start: start + 3_600n,
    end: start + 6_900n,
    revealWindow: 3_600n,
    voidDelay: 21_600n,
    settledAt: 0n,
    status: 1,
    benchmark: zero,
    assets: feeds,
  });
});

it("opens one round of the series, settles it with the exact fee and opens the next one", async () => {
  const { client, priceSource } = local;
  const db = openDatabase();
  const chain = createChainClient(local.url);
  const reader = createRoundReader(chain);
  const lines: string[] = [];
  const logger = createLogger({ stream: { write: (line: string) => void lines.push(line) } });
  // A new set of loops is what a restarted worker has: only the database and the chain remain.
  const organizerStep = async () => {
    const loops = createLoops({
      db,
      client: chain,
      logger,
      deployments: [deployment],
      configured: [deployment],
      pythApiKey: undefined,
      series: { lastStart: 10n ** 11n },
      sending: {
        accounts: { organizer, relayer },
        market: deployment,
        maxFeePerGas: 100n * 10n ** 9n,
      },
    });
    await loops.find(({ name }) => name === "organizer")?.step({ holdsLease: () => true });
  };
  const allRounds = async () => {
    const { number } = await reader.latestBlock();
    const count = await reader.roundCount(deployment, number);
    const ids = Array.from({ length: Number(count) }, (_, index) => BigInt(index + 1));
    return reader.rounds(deployment, ids, number);
  };
  const moveTo = async (timestamp: bigint) => {
    await client.setNextBlockTimestamp({ timestamp });
    await client.mine({ blocks: 1 });
  };

  // 20 minutes before an hour, so that the hour is not skipped.
  const { time } = await reader.latestBlock();
  const start = (time / 3_600n + 2n) * 3_600n;
  await moveTo(start - 1_200n);
  await organizerStep();
  await organizerStep();
  const [first, ...others] = await allRounds();
  expect(others).toEqual([]);
  expect(first).toMatchObject({ start, end: start + 3_300n, status: 1 });
  expect(first?.assets).toEqual(roundTemplates.hour.assets);

  const prices = createSqlitePriceStore(db);
  for (const boundary of ["start", "end"] as const) {
    const at = boundary === "start" ? start : start + 3_300n;
    const price = { price: boundary === "start" ? 100n : 101n, expo: -8, publishTime: at };
    const hash = await client.writeContract({
      ...priceSource,
      functionName: "setPrices",
      args: [at, [price, price]],
    });
    await client.waitForTransactionReceipt({ hash });
    const question = { second: Number(at), feeds: roundTemplates.hour.assets };
    prices.save({ deployment, roundId: 1n, boundary }, question, ["0x0102", "0x03"], 0);
  }
  // The mock refuses any other amount than the fee, as the real price source does.
  await client.waitForTransactionReceipt({
    hash: await client.writeContract({ ...priceSource, functionName: "setFeePerByte", args: [7n] }),
  });

  await moveTo(start + 3_300n);
  await organizerStep();
  await moveTo(start + 3_600n);
  await organizerStep();
  await organizerStep();
  const rounds = await allRounds();
  expect(rounds.map(({ status }) => status)).toEqual([2, 1]);
  expect(rounds[1]?.start).toBe(start + 7_200n);
  expect(lines.join("")).not.toContain('"level":"error"');
  db.close();
});

it("opens nothing when the node did not show the contract of another market at the start", async () => {
  const { client } = local;
  const db = openDatabase();
  const chain = createChainClient(local.url);
  const reader = createRoundReader(chain);
  const logger = createLogger({ stream: { write: () => {} } });
  const missing: Deployment = { ...deployment, market: `0x${"9".repeat(40)}` };
  const all = [deployment, missing];
  const usable = await checkDeployments(
    { client: chain, logger, deployments: { current: deployment, all } },
    new AbortController().signal,
  );
  expect(usable).toEqual([deployment]);
  const organizerStep = async (configured: Deployment[]) => {
    const loops = createLoops({
      db,
      client: chain,
      logger,
      deployments: usable,
      configured,
      pythApiKey: undefined,
      series: { lastStart: 10n ** 11n },
      sending: {
        accounts: { organizer, relayer },
        market: deployment,
        maxFeePerGas: 100n * 10n ** 9n,
      },
    });
    await loops.find(({ name }) => name === "organizer")?.step({ holdsLease: () => true });
    return reader.roundCount(deployment, (await reader.latestBlock()).number);
  };
  const { time } = await reader.latestBlock();
  await client.setNextBlockTimestamp({ timestamp: (time / 3_600n + 2n) * 3_600n - 1_200n });
  await client.mine({ blocks: 1 });

  expect(await organizerStep(all)).toBe(0n);
  expect(await organizerStep([deployment])).toBe(1n);
  db.close();
});

it("gets the events and the prices of a market that the node did not show at the start", async () => {
  const { client, market } = local;
  const start = (await client.getBlock()).timestamp + 600n;
  const args = [start, 480n, [`0x${"1".repeat(64)}`], `0x${"0".repeat(64)}`, 600n, 3_600n];
  const hash = await client.writeContract({ ...market, functionName: "openRound", args });
  await client.waitForTransactionReceipt({ hash });
  await client.setNextBlockTimestamp({ timestamp: start + 480n });
  await client.mine({ blocks: 1 });

  const db = openDatabase();
  let log = "";
  const loops = createLoops({
    db,
    client: createChainClient(local.url),
    logger: createLogger({ stream: { write: (line: string) => void (log += line) } }),
    deployments: [],
    configured: [deployment],
    // The collector then reports the missing key for every price it needs.
    pythApiKey: undefined,
  });
  const step = async (name: string) =>
    loops.find((loop) => loop.name === name)?.step({ holdsLease: () => true });
  const events = () => db.prepare("SELECT name FROM events").all();
  await step("events");
  await step("prices");
  expect(events()).toEqual([]);
  expect(log).not.toContain("pyth_key_rejected");

  await step("deployments");
  await step("events");
  await step("prices");
  expect(events()).toMatchObject([{ name: "RoundOpened" }]);
  expect(log).toContain(`${deployment.market} round 1 end`);
  db.close();
});
