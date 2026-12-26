import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import { zeroHash } from "viem";
import type { ChainClient } from "./client";

/** The same address on every network. One request instead of one for each round. */
export const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11";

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

/** The Pyth feeds whose prices settle this round. The dollar is the zero feed and has no price. */
export function feedsOf({ assets, benchmark }: Pick<Round, "assets" | "benchmark">): Hex[] {
  return benchmark === zeroHash ? [...assets] : [...assets, benchmark];
}

export type RoundReader = {
  latestBlock: () => Promise<{ number: bigint; time: bigint }>;
  /** Ids start at 1, so this is also the last id. */
  roundCount: (deployment: Deployment, blockNumber: bigint) => Promise<bigint>;
  rounds: (deployment: Deployment, ids: bigint[], blockNumber: bigint) => Promise<Round[]>;
};

export function createRoundReader(
  client: Pick<ChainClient, "getBlock" | "readContract" | "multicall">,
): RoundReader {
  return {
    latestBlock: async () => {
      const block = await client.getBlock({ blockTag: "latest" });
      return { number: block.number, time: block.timestamp };
    },
    roundCount: ({ market, abi }, blockNumber) =>
      client.readContract({
        address: market,
        abi: youKnowMarketAbis[abi],
        functionName: "roundCount",
        blockNumber,
      }),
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
        batchSize: 0,
        multicallAddress: MULTICALL,
        blockNumber,
      });
      return rounds.map((round, index) => ({ ...round, id: ids[index] ?? 0n }));
    },
  };
}
