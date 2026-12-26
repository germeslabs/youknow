import { setTimeout as sleep } from "node:timers/promises";
import type { Deployment, Deployments } from "@youknow/shared";
import type { Logger } from "#/platform/logging/logger";
import type { ChainClient } from "./client";

const MAX_PAUSE_MS = 30_000;

type Node = Pick<ChainClient, "getChainId" | "getCode">;

/**
 * Returns the deployments the worker can work with. Reading events from a wrong address gives no error, only an empty
 * list, so this makes sure that the node serves the right chain and that the contracts exist. Throws when the chain or
 * the current deployment is wrong. Any other deployment without a contract is logged and left out: it must not stop the
 * work on the current one. `createDeploymentSearch` looks for it again. Waits while the node does not answer.
 */
export async function checkDeployments(
  deps: { client: Node; logger: Logger; deployments: Deployments; pauseMs?: number },
  signal: AbortSignal,
): Promise<Deployment[]> {
  const { client, logger, deployments } = deps;
  const { current, all } = deployments;
  if (all.length === 0) {
    logger.warn("no deployments in shared/, nothing to watch");
    return [];
  }

  const isUsable = (deployment: Deployment, existing: Set<Deployment>) => {
    if (existing.has(deployment)) return true;
    const problem = `There is no contract at the market address ${deployment.market}`;
    if (deployment === current) throw new Error(problem);
    logger.error(`${problem}. It is not the current deployment, so the worker goes on without it`);
    return false;
  };

  let pause = deps.pauseMs ?? 1_000;
  while (!signal.aborted) {
    const answer = await askNode(client, all).catch((error: unknown) => {
      logger.warn({ err: error }, "the node does not answer, trying again");
    });
    if (answer?.wrongChain) throw new Error(answer.wrongChain);
    if (answer) return all.filter((deployment) => isUsable(deployment, answer.existing));
    await sleep(pause, undefined, { signal }).catch(() => {});
    pause = Math.min(pause * 2, MAX_PAUSE_MS);
  }
  return [];
}

/**
 * Returns a step that looks again for the contracts that were not there at the start, and adds a found one to `found`.
 * One answer of a node that is behind must not leave the rounds of a market unfinished until the next restart.
 */
export function createDeploymentSearch(deps: {
  client: Pick<Node, "getCode">;
  logger: Logger;
  all: Deployment[];
  /** Read by the other loops in every step, so they go on with a new deployment at once. */
  found: Deployment[];
}): () => Promise<void> {
  const { client, logger, all, found } = deps;
  return async () => {
    // Each on its own: a failing answer about one market must not keep the others out.
    const results = await Promise.allSettled(
      all
        .filter((deployment) => !found.includes(deployment))
        .map(async (deployment) => {
          const { market } = deployment;
          if (!(await client.getCode({ address: market }))) return;
          found.push(deployment);
          logger.info({ market }, "found the contract that was missing at the start");
        }),
    );
    const errors = results.flatMap((result) =>
      result.status === "rejected" ? [result.reason as unknown] : [],
    );
    if (errors.length > 0) {
      throw new AggregateError(errors, "Some missing contracts could not be looked up");
    }
  };
}

type NodeAnswer = { wrongChain?: string; existing: Set<Deployment> };

async function askNode(client: Node, deployments: Deployment[]): Promise<NodeAnswer> {
  const existing = new Set<Deployment>();
  // First, because a node of another chain may refuse the other questions, and then the worker would wait forever.
  const chainId = await client.getChainId();
  const foreign = deployments.find((deployment) => deployment.chainId !== chainId);
  if (foreign) {
    const wrongChain = `The node serves chain ${chainId}, but the market ${foreign.market} is on chain ${foreign.chainId}`;
    return { wrongChain, existing };
  }
  for (const deployment of deployments) {
    if (await client.getCode({ address: deployment.market })) existing.add(deployment);
  }
  return { existing };
}
