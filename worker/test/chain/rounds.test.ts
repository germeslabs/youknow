import type { Deployment } from "@youknow/shared";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createChainClient } from "#/platform/chain/client";
import { createRoundReader } from "#/platform/chain/read-rounds";
import { CHAIN_ID, type LocalChain, startLocalChain } from "./local-chain";

let local: LocalChain;
beforeEach(async () => {
  local = await startLocalChain();
}, 20_000);
afterEach(() => local.stop());

it("reads every round in one request, as it was at the given block", async () => {
  const { client, market, usdc } = local;
  const deployment: Deployment = {
    chainId: CHAIN_ID,
    market: market.address,
    abi: 1,
    deployBlock: 1,
    usdc: usdc.address,
    priceSource: usdc.address,
  };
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
