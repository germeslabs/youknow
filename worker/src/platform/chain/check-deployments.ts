import { setTimeout as sleep } from "node:timers/promises";
import type { Deployment, Deployments } from "@youknow/shared";
import type { Logger } from "#/platform/logging/logger";
import type { ChainClient } from "./client";

const MAX_PAUSE_MS = 30_000;

type Node = Pick<ChainClient, "getChainId" | "getCode">;

/**
 * Returns the deployments the worker can work with. Reading events from a wrong address gives no error, only an empty
 * list, so this makes sure that the node serves the right chain and that the contracts exist. Throws when the chain or
 * the current deployment is wrong. An old deployment without a contract is logged and left out: it must not stop the
 * work on the current one. Waits while the node does not answer.
 */
export async function checkDeployments(
  deps: { client: Node; logger: Logger; deployments: Deployments; pauseMs?: number },
  signal: AbortSignal,
): Promise<Deployment[]> {
  const { client, logger, deployments } = deps;
  if (deployments.all.length === 0) {
    logger.warn("no deployments in shared/, nothing to watch");
    return [];
  }

  let pause = deps.pauseMs ?? 1_000;
  while (!signal.aborted) {
    const found = await askNode(client, deployments.all).catch((error: unknown) => {
      logger.warn({ err: error }, "the node does not answer, trying again");
    });
    if (found) return chooseUsable(found, deployments, logger);
    await sleep(pause, undefined, { signal }).catch(() => {});
    pause = Math.min(pause * 2, MAX_PAUSE_MS);
  }
  return [];
}

type NodeAnswer = { chainId: number; existing: Set<Deployment> };

async function askNode(client: Node, deployments: Deployment[]): Promise<NodeAnswer> {
  const chainId = await client.getChainId();
  const existing = new Set<Deployment>();
  for (const deployment of deployments) {
    if (await client.getCode({ address: deployment.market })) existing.add(deployment);
  }
  return { chainId, existing };
}

function chooseUsable(
  { chainId, existing }: NodeAnswer,
  { current, all }: Deployments,
  logger: Logger,
): Deployment[] {
  return all.filter((deployment) => {
    const { market, chainId: expected } = deployment;
    if (chainId !== expected) {
      throw new Error(
        `The node serves chain ${chainId}, but the market ${market} is on chain ${expected}`,
      );
    }
    if (existing.has(deployment)) return true;
    const problem = `There is no contract at the market address ${market}`;
    if (deployment === current) throw new Error(problem);
    logger.error(`${problem}. This old deployment is not watched`);
    return false;
  });
}
