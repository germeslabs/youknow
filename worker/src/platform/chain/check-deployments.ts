import { setTimeout as sleep } from "node:timers/promises";
import type { Deployment } from "@youknow/shared";
import type { Logger } from "#/platform/logging/logger";
import type { ChainClient } from "./client";

const MAX_PAUSE_MS = 30_000;

/**
 * Makes sure that the node serves the right chain and that every market exists there. Reading events from a wrong
 * address gives no error, only an empty list. Throws when something is wrong, and waits while the node does not answer.
 */
export async function checkDeployments(
  deps: {
    client: Pick<ChainClient, "getChainId" | "getCode">;
    logger: Logger;
    deployments: Deployment[];
    pauseMs?: number;
  },
  signal: AbortSignal,
): Promise<void> {
  const { client, logger, deployments } = deps;
  if (deployments.length === 0) {
    logger.warn("no deployments in shared/, nothing to watch");
    return;
  }

  for (
    let pause = deps.pauseMs ?? 1_000;
    !signal.aborted;
    pause = Math.min(pause * 2, MAX_PAUSE_MS)
  ) {
    let problem: string | undefined;
    try {
      problem = await findProblem(client, deployments);
    } catch (error) {
      logger.warn({ err: error }, "the node does not answer, trying again");
      await sleep(pause, undefined, { signal }).catch(() => {});
      continue;
    }
    if (problem) throw new Error(problem);
    return;
  }
}

async function findProblem(
  client: Pick<ChainClient, "getChainId" | "getCode">,
  deployments: Deployment[],
): Promise<string | undefined> {
  const chainId = await client.getChainId();
  for (const { market, chainId: expected } of deployments) {
    if (chainId !== expected) {
      return `The node serves chain ${chainId}, but the market ${market} is on chain ${expected}`;
    }
    if (!(await client.getCode({ address: market }))) {
      return `There is no contract at the market address ${market}`;
    }
  }
  return undefined;
}
