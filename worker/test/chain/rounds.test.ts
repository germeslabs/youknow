import { type Deployment, hashForecast, roundTemplates } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import type { Hex } from "viem";
import { afterEach, beforeEach, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { createLoops } from "#/composition/loops";
import { sendByHand } from "#/composition/send-by-hand";
import { createSqlitePriceStore } from "#/features/prices/adapters/sqlite-price-store";
import { createSettlementTrial } from "#/features/rounds/adapters/viem-settlement-trial";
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
      current: deployment,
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
      args: [at, roundTemplates.hour.assets.map(() => price)],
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

it("reveals the forecasts of a settled round and pays both sides from the relayer wallet", async () => {
  const { client, market, usdc, priceSource } = local;
  const db = openDatabase();
  const lowercase = { ...deployment, market: deployment.market.toLowerCase() as Hex };
  let log = "";
  const loops = createLoops({
    db,
    client: createChainClient(local.url),
    logger: createLogger({ stream: { write: (line: string) => void (log += line) } }),
    deployments: [lowercase],
    current: lowercase,
    configured: [lowercase],
    pythApiKey: undefined,
    sending: {
      accounts: { organizer, relayer },
      market: lowercase,
      maxFeePerGas: 100n * 10n ** 9n,
    },
  });
  const step = (name: string) =>
    loops.find((loop) => loop.name === name)?.step({ holdsLease: () => true });
  const relayerStep = () => step("relayer");
  const send = async (contract: LocalChain["market"], functionName: string, args: unknown[]) => {
    const hash = await client.writeContract({ ...contract, functionName, args });
    expect((await client.waitForTransactionReceipt({ hash })).status).toBe("success");
  };
  const entry = async () => {
    const reader = createRoundReader(createChainClient(local.url));
    const { number } = await reader.latestBlock();
    return (await reader.entries(lowercase, [1n], number))[0];
  };

  const buyer = privateKeyToAccount(`0x${"7".repeat(64)}`);
  await client.setBalance({ address: buyer.address, value: 10n ** 18n });
  const sendAsBuyer = async (
    contract: LocalChain["market"],
    functionName: string,
    args: unknown[],
  ) => {
    const hash = await client.writeContract({ ...contract, functionName, args, account: buyer });
    expect((await client.waitForTransactionReceipt({ hash })).status).toBe("success");
  };
  const start = (await client.getBlock()).timestamp + 600n;
  const feed: Hex = `0x${"1".repeat(64)}`;
  await send(market, "openRound", [start, 480n, [feed], `0x${"0".repeat(64)}`, 600n, 3_600n]);
  const forecast = {
    roundId: 1n,
    seller: organizer.address,
    probs: [6_500],
    salt: `0x${"5a".repeat(32)}` as Hex,
  };
  const commitHash = hashForecast(forecast);
  await send(usdc, "mint", [organizer.address, 10n ** 7n]);
  await send(usdc, "approve", [market.address, 10n ** 7n]);
  await send(market, "commitForecast", [1n, commitHash, 1_000_000n, 1_600_000n]);
  await send(usdc, "mint", [buyer.address, 10n ** 7n]);
  await sendAsBuyer(usdc, "approve", [market.address, 10n ** 7n]);
  await sendAsBuyer(market, "buyForecast", [1n]);
  db.prepare("INSERT INTO envelopes VALUES (?, ?, ?, '1', ?, ?, ?, 1)").run(
    CHAIN_ID,
    lowercase.market,
    commitHash,
    organizer.address.toLowerCase(),
    JSON.stringify(forecast.probs),
    forecast.salt,
  );

  // The round is still open, so nothing is published, not even to the node.
  await relayerStep();
  expect(await client.getTransactionCount({ address: relayer.address })).toBe(0);

  for (const at of [start, start + 480n]) {
    await send(priceSource, "setPrices", [at, [{ price: at, expo: -8, publishTime: at }]]);
  }
  await client.setNextBlockTimestamp({ timestamp: start + 480n });
  await send(market, "settleRound", [1n, [], []]);
  await step("events");
  // One step reveals, one refunds the buyer and pays the seller. A look that found nothing delays the first.
  await expect
    .poll(
      async () => {
        await relayerStep();
        const { status, payoutClaimed } = (await entry()) ?? {};
        return { status, payoutClaimed };
      },
      { timeout: 15_000, interval: 500 },
    )
    .toEqual({ status: 2, payoutClaimed: true });
  const read = (contract: LocalChain["market"], functionName: string, args: unknown[]) =>
    client.readContract({ ...contract, functionName, args });
  expect(await read(market, "purchaseOf", [1n, buyer.address])).toBe(2);
  // The reveal, and the refund together with the payout.
  expect(await client.getTransactionCount({ address: relayer.address })).toBe(2);
  // 65% was right: the seller gets 55.9% of the price, the buyer the rest, and nothing is left in the market.
  expect(await read(usdc, "balanceOf", [organizer.address])).toBe(10n ** 7n + 559_000n);
  expect(await read(usdc, "balanceOf", [buyer.address])).toBe(10n ** 7n - 559_000n);
  expect(await read(market, "escrowed", [])).toBe(0n);
  expect(log).not.toContain(forecast.salt.slice(2));
  expect(log).not.toContain('"level":"error"');
  db.close();
});

it("marks an unsold entry that nobody has revealed, from the organizer wallet", async () => {
  const { client, market, usdc, priceSource } = local;
  const db = openDatabase();
  const loops = createLoops({
    db,
    client: createChainClient(local.url),
    logger: createLogger({ stream: { write: () => {} } }),
    deployments: [deployment],
    current: deployment,
    configured: [deployment],
    pythApiKey: undefined,
    sending: {
      accounts: { organizer, relayer },
      market: deployment,
      maxFeePerGas: 100n * 10n ** 9n,
    },
  });
  const send = async (contract: LocalChain["market"], functionName: string, args: unknown[]) => {
    const hash = await client.writeContract({ ...contract, functionName, args });
    expect((await client.waitForTransactionReceipt({ hash })).status).toBe("success");
  };
  const start = (await client.getBlock()).timestamp + 600n;
  const feed: Hex = `0x${"1".repeat(64)}`;
  await send(market, "openRound", [start, 480n, [feed], `0x${"0".repeat(64)}`, 600n, 3_600n]);
  await send(usdc, "mint", [organizer.address, 10n ** 7n]);
  await send(usdc, "approve", [market.address, 10n ** 7n]);
  await send(market, "commitForecast", [1n, feed, 1_000_000n, 1_600_000n]);
  for (const at of [start, start + 480n]) {
    await send(priceSource, "setPrices", [at, [{ price: at, expo: -8, publishTime: at }]]);
  }
  await client.setNextBlockTimestamp({ timestamp: start + 480n });
  await send(market, "settleRound", [1n, [], []]);
  await client.setNextBlockTimestamp({ timestamp: start + 1_080n });
  await client.mine({ blocks: 1 });

  await loops.find(({ name }) => name === "organizer")?.step({ holdsLease: () => true });
  const reader = createRoundReader(createChainClient(local.url));
  const [entry] = await reader.entries(deployment, [1n], (await reader.latestBlock()).number);
  expect(entry?.status).toBe(3);
  db.close();
});

it("learns from the contract why it refuses the prices of a round", async () => {
  const { client, market, priceSource } = local;
  const start = (await client.getBlock()).timestamp + 600n;
  const feed: Hex = `0x${"1".repeat(64)}`;
  const send = async (contract: LocalChain["market"], functionName: string, args: unknown[]) => {
    const hash = await client.writeContract({ ...contract, functionName, args });
    expect((await client.waitForTransactionReceipt({ hash })).status).toBe("success");
  };
  await send(market, "openRound", [start, 480n, [feed], `0x${"0".repeat(64)}`, 600n, 3_600n]);
  await client.setNextBlockTimestamp({ timestamp: start + 480n });
  await client.mine({ blocks: 1 });
  const trial = createSettlementTrial(createChainClient(local.url), organizer.address);
  const attempt = async (fee: bigint) =>
    trial.rejection(deployment, 1n, { start: [], end: [], fee }, await client.getBlockNumber());
  const setPrice = async (at: bigint, price: bigint) =>
    send(priceSource, "setPrices", [at, [{ price, expo: -8, publishTime: at }]]);

  expect(await attempt(0n)).toBe("BadOracleData");
  await setPrice(start, 0n);
  await setPrice(start + 480n, 1n);
  expect(await attempt(0n)).toBe("BadOraclePrice");
  await setPrice(start, 1n);
  expect(await attempt(0n)).toBeUndefined();
  // The feed was silent for the whole round, and one price would count for both ends.
  await send(priceSource, "setPrices", [
    start,
    [{ price: 1n, expo: -8, publishTime: start + 480n }],
  ]);
  expect(await attempt(0n)).toBe("BadOraclePrice");
  await send(priceSource, "setPrices", [
    start,
    [{ price: 1n, expo: -8, publishTime: start + 479n }],
  ]);
  expect(await attempt(0n)).toBeUndefined();
  await send(priceSource, "setFee", [5n]);
  expect(await attempt(1n)).toBe("InsufficientFee");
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
      current: deployment,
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

it("settles and reveals by hand from another wallet, each only once", async () => {
  const { client, market, usdc, priceSource } = local;
  const db = openDatabase();
  const chain = createChainClient(local.url);
  const lowercase = { ...deployment, market: deployment.market.toLowerCase() as Hex };
  const helper = privateKeyToAccount(`0x${"7".repeat(64)}`);
  await client.setBalance({ address: helper.address, value: 10n ** 18n });
  const send = async (contract: LocalChain["market"], functionName: string, args: unknown[]) => {
    const hash = await client.writeContract({ ...contract, functionName, args });
    expect((await client.waitForTransactionReceipt({ hash })).status).toBe("success");
  };
  const output: string[] = [];
  const byHand = (command: "settle" | "reveal") =>
    sendByHand({
      command,
      id: 1n,
      deployment: lowercase,
      db,
      client: chain,
      account: helper,
      prices: { load: () => ["0x01"], findEvidence: async () => ({ kind: "unknown" }) },
      maxFeePerGas: 100n * 10n ** 9n,
      print: (text) => void output.push(text),
      waitMs: 10_000,
    });

  const start = (await client.getBlock()).timestamp + 600n;
  const feed: Hex = `0x${"1".repeat(64)}`;
  await send(market, "openRound", [start, 480n, [feed], `0x${"0".repeat(64)}`, 600n, 3_600n]);
  const salt: Hex = `0x${"5a".repeat(32)}`;
  const forecast = { roundId: 1n, seller: organizer.address, probs: [6_500], salt };
  const commitHash = hashForecast(forecast);
  await send(usdc, "mint", [organizer.address, 10n ** 7n]);
  await send(usdc, "approve", [market.address, 10n ** 7n]);
  await send(market, "commitForecast", [1n, commitHash, 1_000_000n, 1_600_000n]);
  db.prepare("INSERT INTO envelopes VALUES (?, ?, ?, '1', ?, '[6500]', ?, 1)").run(
    CHAIN_ID,
    lowercase.market,
    commitHash,
    organizer.address.toLowerCase(),
    salt,
  );
  for (const at of [start, start + 480n]) {
    await send(priceSource, "setPrices", [at, [{ price: at, expo: -8, publishTime: at }]]);
  }

  await expect(byHand("settle")).rejects.toThrow("The round ends at");
  await expect(byHand("reveal")).rejects.toThrow("is not settled");
  expect(await client.getTransactionCount({ address: helper.address })).toBe(0);

  await client.setNextBlockTimestamp({ timestamp: start + 480n });
  await client.mine({ blocks: 1 });
  await byHand("settle");
  await expect(byHand("settle")).rejects.toThrow("already settled");
  await byHand("reveal");
  await expect(byHand("reveal")).rejects.toThrow("already has a score");
  expect(await client.getTransactionCount({ address: helper.address })).toBe(2);
  expect(output.filter((line) => line.startsWith("Done"))).toHaveLength(2);
  expect(output.join("")).not.toContain(salt.slice(2));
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
    current: undefined,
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
