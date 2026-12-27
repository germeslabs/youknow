import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import { zeroHash } from "viem";
import type { ChainClient } from "./client";

/** The same address on every network. One request for many calls. */
export const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11";

/**
 * How many bytes of calls go into one request, about 480 calls. A node refuses a request that is too large: on
 * 27 December one with 2,049 calls got the status 413. All requests of one reading name the same block.
 */
export const MULTICALL_BYTES = 32_768;

type Hex = `0x${string}`;

/** A round as the contract has it. Times are seconds since 1970. */
export type Round = {
  id: bigint;
  start: bigint;
  end: bigint;
  revealWindow: bigint;
  voidDelay: bigint;
  settledAt: bigint;
  /** `RoundStatus` in `shared/`. */
  status: number;
  benchmark: Hex;
  assets: readonly Hex[];
};

export type Entry = {
  id: bigint;
  roundId: bigint;
  seller: Hex;
  /** `EntryStatus` in `shared/`. */
  status: number;
  payoutClaimed: boolean;
  commitHash: Hex;
  sold: bigint;
};

/** The Pyth feeds whose prices settle this round. The dollar is the zero feed and has no price. */
export function feedsOf({ assets, benchmark }: Pick<Round, "assets" | "benchmark">): Hex[] {
  return benchmark === zeroHash ? [...assets] : [...assets, benchmark];
}

export type RoundReader = {
  latestBlock: () => Promise<{ number: bigint; time: bigint }>;
  /** Ids start at 1, so this is also the last id. */
  roundCount: (deployment: Deployment, blockNumber: bigint) => Promise<bigint>;
  rounds: (deployment: Deployment, ids: bigint[], blockNumber: bigint) => Promise<Round[]>;
  entryCount: (deployment: Deployment, blockNumber: bigint) => Promise<bigint>;
  entries: (deployment: Deployment, ids: bigint[], blockNumber: bigint) => Promise<Entry[]>;
};

export function createRoundReader(
  client: Pick<ChainClient, "getBlock" | "readContract" | "multicall">,
): RoundReader {
  const count = (
    { market, abi }: Deployment,
    functionName: "roundCount" | "entryCount",
    blockNumber: bigint,
  ) =>
    client.readContract({
      address: market,
      abi: youKnowMarketAbis[abi],
      functionName,
      blockNumber,
    });

  return {
    latestBlock: async () => {
      const block = await client.getBlock({ blockTag: "latest" });
      return { number: block.number, time: block.timestamp };
    },
    roundCount: (deployment, blockNumber) => count(deployment, "roundCount", blockNumber),
    entryCount: (deployment, blockNumber) => count(deployment, "entryCount", blockNumber),
    rounds: async ({ market, abi }, ids, blockNumber) => {
      if (ids.length === 0) return [];
      const rounds = await client.multicall({
        contracts: ids.map(
          (id) =>
            ({
              address: market,
              abi: youKnowMarketAbis[abi],
              functionName: "getRound",
              args: [id],
            }) as const,
        ),
        allowFailure: false,
        batchSize: MULTICALL_BYTES,
        multicallAddress: MULTICALL,
        blockNumber,
      });
      return rounds.map((round, index) => ({ ...round, id: ids[index] ?? 0n }));
    },
    entries: async ({ market, abi }, ids, blockNumber) => {
      if (ids.length === 0) return [];
      const entries = await client.multicall({
        contracts: ids.map(
          (id) =>
            ({
              address: market,
              abi: youKnowMarketAbis[abi],
              functionName: "getEntry",
              args: [id],
            }) as const,
        ),
        allowFailure: false,
        batchSize: MULTICALL_BYTES,
        multicallAddress: MULTICALL,
        blockNumber,
      });
      return entries.map((entry, index) => ({ ...entry, id: ids[index] ?? 0n }));
    },
  };
}
