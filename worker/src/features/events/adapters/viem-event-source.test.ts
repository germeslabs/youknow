import { youKnowMarketAbis } from "@youknow/shared";
import { encodeAbiParameters, encodeEventTopics, type Log } from "viem";
import { expect, it, vi } from "vitest";
import type { ChainClient } from "#/platform/chain/client";
import { createLogger } from "#/platform/logging/logger";
import { createViemEventSource } from "./viem-event-source";

const market = {
  chainId: 84532,
  market: "0x00000000000000000000000000000000000000aa",
  abi: 1,
  deployBlock: 1,
  usdc: "0x00000000000000000000000000000000000000bb",
  priceSource: "0x00000000000000000000000000000000000000cc",
} as const;
const seller = "0xAbCdEfabcdefabcdefabcdefabcdefabcdefabcd".toLowerCase() as `0x${string}`;
const salt = `0x${"0f".repeat(32)}` as const;

const revealed = {
  address: market.market,
  blockNumber: 7n,
  blockTimestamp: 1_800_000_000n,
  transactionHash: `0x${"AB".repeat(32)}`,
  logIndex: 3,
  topics: encodeEventTopics({
    abi: youKnowMarketAbis[1],
    eventName: "ForecastRevealed",
    args: { roundId: 1n, entryId: 2n ** 60n, seller },
  }),
  data: encodeAbiParameters(
    [{ type: "uint16[]" }, { type: "bytes32" }, { type: "int256" }],
    [[8_000, 2_000], salt, -15_040_000_000n],
  ),
} as unknown as Log;

function setUp(logs: Log[]) {
  const getLogs = vi.fn(async () => logs);
  const lines: string[] = [];
  const logger = createLogger({ stream: { write: (line: string) => void lines.push(line) } });
  const client = { getLogs } as unknown as ChainClient;
  return { source: createViemEventSource(client, logger), getLogs, lines };
}

it("stores integers as decimal strings and hashes in lowercase", async () => {
  const [event] = await setUp([revealed]).source.getEvents(market, { from: 1, to: 10 });
  expect(event).toEqual({
    blockNumber: 7,
    blockTime: 1_800_000_000,
    txHash: `0x${"ab".repeat(32)}`,
    logIndex: 3,
    name: "ForecastRevealed",
    roundId: "1",
    entryId: "1152921504606846976",
    account: seller,
    data: {
      roundId: "1",
      entryId: "1152921504606846976",
      seller,
      probs: ["8000", "2000"],
      salt,
      score: "-15040000000",
    },
  });
});

it("asks for at most 200 blocks at a time, without gaps", async () => {
  const { source, getLogs } = setUp([]);
  await source.getEvents(market, { from: 1_000, to: 1_450 });
  expect(getLogs.mock.calls).toEqual(
    [
      [1_000n, 1_199n],
      [1_200n, 1_399n],
      [1_400n, 1_450n],
    ].map(([fromBlock, toBlock]) => [{ address: market.market, fromBlock, toBlock }]),
  );
});

it("logs an error for an event that is not in the ABI", async () => {
  const unknown = { ...revealed, topics: [`0x${"11".repeat(32)}`] } as unknown as Log;
  const { source, lines } = setUp([unknown, revealed]);
  expect(await source.getEvents(market, { from: 1, to: 10 })).toHaveLength(1);
  expect(lines.join()).toContain("does not match the contract");
});

it("fails when the node leaves out the time of an event", async () => {
  const { source } = setUp([{ ...revealed, blockTimestamp: undefined } as unknown as Log]);
  await expect(source.getEvents(market, { from: 1, to: 10 })).rejects.toThrow("without its block");
});
