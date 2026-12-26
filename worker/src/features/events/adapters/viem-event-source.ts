import { type AbiVersion, youKnowMarketAbis } from "@youknow/shared";
import { decodeEventLog, type Log } from "viem";
import type { ChainClient } from "#/platform/chain/client";
import type { Logger } from "#/platform/logging/logger";
import { describeArguments, type MarketEvent } from "../domain/event";
import type { BlockRange, EventSource } from "../ports/event-source";

/** The public node answers no request for more blocks. */
const BLOCKS_PER_REQUEST = 200;

export function createViemEventSource(
  client: Pick<ChainClient, "getBlock" | "getLogs">,
  logger: Logger,
): EventSource {
  return {
    getLatestBlock: async () => {
      const block = await client.getBlock({ blockTag: "latest" });
      return { number: Number(block.number), time: Number(block.timestamp) };
    },
    getEvents: async ({ market, abi }, range) => {
      const logs = await Promise.all(
        split(range).map(({ from, to }) =>
          client.getLogs({ address: market, fromBlock: BigInt(from), toBlock: BigInt(to) }),
        ),
      );
      return logs.flat().flatMap((log) => {
        const event = toMarketEvent(log, abi);
        if (event) return [event];
        logger.error(
          { market, txHash: log.transactionHash, logIndex: log.logIndex },
          "skipped an event that is not in the ABI: the ABI does not match the contract",
        );
        return [];
      });
    },
  };
}

function split({ from, to }: BlockRange): BlockRange[] {
  const ranges: BlockRange[] = [];
  for (let start = from; start <= to; start += BLOCKS_PER_REQUEST) {
    ranges.push({ from: start, to: Math.min(start + BLOCKS_PER_REQUEST - 1, to) });
  }
  return ranges;
}

function toMarketEvent(log: Log, abi: AbiVersion): MarketEvent | undefined {
  const { blockNumber, blockTimestamp, transactionHash, logIndex } = log;
  if (blockNumber === null || transactionHash === null || logIndex === null || !blockTimestamp) {
    throw new Error("The node returned an event without its block, time or transaction");
  }
  const decoded = decode(log, abi);
  if (!decoded) return undefined;
  return {
    blockNumber: Number(blockNumber),
    blockTime: Number(blockTimestamp),
    txHash: transactionHash.toLowerCase(),
    logIndex,
    name: decoded.eventName,
    ...describeArguments(decoded.args),
  };
}

function decode({ data, topics }: Log, abi: AbiVersion) {
  try {
    return decodeEventLog({ abi: youKnowMarketAbis[abi], data, topics });
  } catch {
    return undefined;
  }
}
