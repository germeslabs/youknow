import { randomUUID } from "node:crypto";
import { type Deployment, type RoundTemplateName, roundTemplates } from "@youknow/shared";
import type { RequestResult, RoundRequests } from "../ports/round-requests";

/** With less, the transaction may not be mined before the start. */
const SHORTEST_DELAY_S = 30;
/** How long to wait for an answer after the start. By then the worker has opened the round or given up. */
const ANSWER_AFTER_START_MS = 30_000;

/**
 * Asks the running worker for a round and waits for the answer: only the worker may use the organizer wallet. Nothing
 * comes back when the worker does not answer. The request then stays, and fails once its start has passed.
 */
export async function requestRound(deps: {
  requests: RoundRequests;
  deployment: Deployment;
  template: RoundTemplateName;
  delayS: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  onQueued: (start: number) => void;
}): Promise<RequestResult | undefined> {
  const { requests, deployment, template, delayS, now, sleep, onQueued } = deps;
  if (!Number.isInteger(delayS) || delayS < SHORTEST_DELAY_S) {
    throw new Error(`the delay must be a whole number of seconds, at least ${SHORTEST_DELAY_S}`);
  }
  const id = randomUUID();
  const start = Math.ceil(now() / 1_000) + delayS;
  const { chainId, market } = deployment;
  requests.add({ id, chainId, market, template, start: BigInt(start) }, now());
  onQueued(start);

  while (now() < start * 1_000 + ANSWER_AFTER_START_MS) {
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
