import { setTimeout as sleep } from "node:timers/promises";
import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import { BaseError, ContractFunctionRevertedError, ContractFunctionZeroDataError } from "viem";
import type { Logger } from "#/platform/logging/logger";
import type { ChainClient } from "./client";

const MAX_PAUSE_MS = 30_000;

type Address = `0x${string}`;
export type Wallets = { organizer: Address; relayer: Address };

/**
 * Compares the current market with `shared/` and with the worker's wallets. The contract fixes all four addresses at
 * deployment, so a difference means a wrong file or keys in each other's place. Throws and names every difference.
 * Waits while the node does not answer.
 */
export async function checkMarket(
  deps: {
    client: Pick<ChainClient, "readContract">;
    logger: Logger;
    market: Deployment;
    /** Not given when the worker has no keys. */
    wallets?: Wallets;
    pauseMs?: number;
  },
  signal: AbortSignal,
): Promise<void> {
  const { client, logger, market, wallets } = deps;
  let pause = deps.pauseMs ?? 1_000;
  while (!signal.aborted) {
    const wrong = await findMarketMistakes(client, market, wallets).catch((error: unknown) => {
      logger.warn({ err: error }, "the node does not answer, trying again");
    });
    if (wrong) {
      if (wrong.length === 0) return;
      throw new Error(`The market ${market.market} does not match. ${wrong.join(". ")}`);
    }
    await sleep(pause, undefined, { signal }).catch(() => {});
    pause = Math.min(pause * 2, MAX_PAUSE_MS);
  }
}

/**
 * Every difference between the deployed contract and what `shared/` and the wallets say, in words. Rejects when the node
 * does not answer.
 */
export async function findMarketMistakes(
  client: Pick<ChainClient, "readContract">,
  market: Deployment,
  wallets?: Wallets,
): Promise<string[]> {
  const expected = { usdc: market.usdc, priceSource: market.priceSource, ...wallets };
  const names = Object.keys(expected) as (keyof typeof expected)[];
  const read = async (functionName: (typeof names)[number]) => {
    const abi = youKnowMarketAbis[market.abi];
    const address = await client.readContract({ address: market.market, abi, functionName });
    return address.toLowerCase();
  };
  const actual = await Promise.all(names.map(read)).catch((error: unknown) => {
    if (!isContractAnswer(error)) throw error;
  });
  if (!actual) return [`The contract at ${market.market} is not a market`];
  return names.flatMap((name, index) => {
    const wanted = expected[name]?.toLowerCase();
    return actual[index] === wanted ? [] : [`${name}() is ${actual[index]}, expected ${wanted}`];
  });
}

/** The node has answered, and asking again would not help. */
function isContractAnswer(error: unknown): boolean {
  return (
    error instanceof BaseError &&
    error.walk(
      (cause) =>
        cause instanceof ContractFunctionRevertedError ||
        cause instanceof ContractFunctionZeroDataError,
    ) !== null
  );
}
