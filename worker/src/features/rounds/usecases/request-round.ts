import { randomUUID } from "node:crypto";
import { type Deployment, type RoundTemplateName, roundTemplates } from "@youknow/shared";
import type { RequestResult, RoundRequests } from "../ports/round-requests";

/** With less, the transaction may not be mined before the start. */
const SHORTEST_DELAY_S = 30;
/** `MAX_SPAN` of the contract, 30 days: it opens no round that starts later. */
const LONGEST_DELAY_S = 2_592_000;
/** How long to wait for an answer after the start. By then the worker has opened the round or given up. */
const ANSWER_AFTER_START_MS = 30_000;

/**
 * Asks the running worker for a round and waits for the answer: only the worker may use the organizer wallet. Nothing
 * comes back when the worker does not answer or cannot read the market. The request then stays. The worker finishes it
 * at its next reading of the market, and never opens the round after its start.
 */
export async function requestRound(deps: {
  requests: RoundRequests;
  deployment: Deployment;
  template: RoundTemplateName;
  delayS: number;
  /** The time of the latest block in seconds. The worker and the contract compare the start with it. */
  blockTime: () => Promise<bigint>;
  /** Only for the time the answer takes. */
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  onQueued: (start: bigint) => void;
}): Promise<RequestResult | undefined> {
  const { requests, deployment, template, delayS, blockTime, now, sleep, onQueued } = deps;
  if (!Number.isInteger(delayS) || delayS < SHORTEST_DELAY_S || delayS > LONGEST_DELAY_S) {
    throw new Error(
      `the delay must be a whole number of seconds from ${SHORTEST_DELAY_S} to ${LONGEST_DELAY_S}`,
    );
  }
  const id = randomUUID();
  const start = (await blockTime()) + BigInt(delayS);
  const askedAt = now();
  const { chainId, market } = deployment;
  requests.add({ id, chainId, market, template, start }, askedAt);
  onQueued(start);

  while (now() - askedAt < delayS * 1_000 + ANSWER_AFTER_START_MS) {
    const result = requests.resultOf(id);
    if (result) return result;
    await sleep(1_000);
  }
  return requests.resultOf(id);
}

export function parseTemplate(name: string): RoundTemplateName {
  if (Object.hasOwn(roundTemplates, name)) return name as RoundTemplateName;
  throw new Error(`the template must be one of: ${Object.keys(roundTemplates).join(", ")}`);
}
