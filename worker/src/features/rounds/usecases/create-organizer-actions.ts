import { type Deployment, RoundStatus, roundTemplates } from "@youknow/shared";
import { createFinality } from "#/platform/chain/finality";
import type { Round, RoundReader } from "#/platform/chain/read-rounds";
import {
  openKey,
  openRound,
  type RoundAction,
  settleKey,
  settleRound,
  voidKey,
  voidRound,
} from "../domain/action";
import { nextSeriesStart } from "../domain/schedule";
import type { LoadPricesFn, SettlementFeeFn } from "../ports/prices";
import type { RequestResult, RoundRequest, RoundRequests } from "../ports/round-requests";
import type { VoidCheck } from "./create-void-check";
import { parseTemplate } from "./request-round";

const SETTLEMENT_LATE_S = 600n;
/** One failed answer is normal. */
const UNREADABLE_AFTER_MS = 3 * 60_000;
/** A failure before the queue sees the action. The queue has its own pauses for everything after that. */
const PREPARE_RETRY_MS = 15_000;

type Market = { deployment: Deployment; rounds: Round[] };
type OpenRequest = {
  request: RoundRequest;
  deployment: Deployment;
  template: (typeof roundTemplates)[keyof typeof roundTemplates];
};

/**
 * Chooses the next transaction of the organizer: first settling, then voiding what can never be settled, then settling
 * again what has failed, then opening what a person asked for, then the series. It keeps no plan: every time it looks at the contract, at the block it was given, and finds what is missing.
 */
export function createOrganizerActions(deps: {
  reader: RoundReader;
  loadPrices: LoadPricesFn;
  settlementFee: SettlementFeeFn;
  voidCheck: VoidCheck;
  requests: Pick<RoundRequests, "queued" | "finish">;
  /** What is wrong with a deployment, in words. Rejects when the node does not answer. */
  findMistakes: (deployment: Deployment) => Promise<string[]>;
  /** Every deployment whose rounds must be finished. */
  deployments: Deployment[];
  /** Those whose events and prices are collected. Others get no new round. Read in every step, because it can grow. */
  watched: readonly Deployment[];
  /** Where the series runs. */
  current: Deployment;
  /** Not given when the series is off. `lastStart` is in seconds since 1970. */
  series?: { lastStart: bigint };
  reportProblem: (
    code: "market_unreadable" | "settlement_late",
    subject: string,
    isOpen: boolean,
  ) => void;
  /** Called when one market or round fails and the work goes on with the others. */
  onError: (error: unknown, subject: string) => void;
  now: () => number;
}) {
  const { reader, loadPrices, settlementFee, voidCheck, requests, findMistakes } = deps;
  const { deployments, watched, current, series, reportProblem, onError, now } = deps;
  /** Rounds that were settled or voided for good. They are still needed to see which starts are taken. */
  const closed = new Map<string, Map<bigint, Round>>();
  const isFinal = createFinality<string>();
  /** Since when each market could not be read. */
  const unreadable = new Map<string, number>();
  const notBefore = new Map<string, number>();
  /** When each settlement was chosen last. If such a round is still open, the settlement has failed. */
  const triedAt = new Map<string, number>();
  /** Failing settlements get at most every second step. With enough of them one is always due, and nothing else would run. */
  let hasJustRetried = false;

  return async function chooseAction(state: {
    block: { number: bigint; timestampMs: number };
    isDelayed: (actionKey: string) => boolean;
  }): Promise<RoundAction | undefined> {
    const { block, isDelayed } = state;
    const time = BigInt(Math.floor(block.timestampMs / 1_000));
    const markets = await readMarkets(block.number);
    // Before any action: a settlement goes first, and the next step may not be able to read the market again.
    const openRequests = reconcileRequests(markets, time);

    const ended = markets
      .flatMap(({ deployment, rounds }) => rounds.map((round) => ({ deployment, round })))
      .filter(({ round }) => round.status === RoundStatus.Open && time >= round.end)
      .toSorted((a, b) => Number(a.round.end - b.round.end));
    const settle = async (isRetry: boolean): Promise<RoundAction | undefined> => {
      // The one that has waited longest since its last attempt goes first. With the oldest round first, a few rounds that
      // fail for good would take every retry.
      const candidates = ended
        .map((item) => ({ ...item, key: settleKey(item.deployment, item.round.id) }))
        .filter(({ key }) => triedAt.has(key) === isRetry)
        .toSorted((a, b) => (triedAt.get(a.key) ?? 0) - (triedAt.get(b.key) ?? 0));
      for (const { deployment, round, key } of candidates) {
        if (isDelayed(key) || now() < (notBefore.get(key) ?? 0)) continue;
        const action = await prepareSettlement(deployment, round, block.number);
        if (!action) continue;
        triedAt.set(key, now());
        return action;
      }
      return undefined;
    };
    const settlement = await settle(false);
    if (settlement) return settlement;

    // One check in a step, because it waits for the price server. The next step comes in 3 seconds.
    // The round that has waited longest goes first: with slow answers the oldest rounds are due again too soon.
    const [doubtful] = ended
      .filter(
        ({ deployment, round }) =>
          time >= round.end + round.voidDelay && !isDelayed(voidKey(deployment, round.id)),
      )
      .map((item) => ({ ...item, nextAt: voidCheck.nextAt(item.deployment, item.round) }))
      .filter(({ nextAt }) => now() >= nextAt)
      .toSorted((a, b) => a.nextAt - b.nextAt);
    if (doubtful) {
      const { deployment, round } = doubtful;
      try {
        if (await voidCheck.isHopeless(deployment, round, { number: block.number, time })) {
          return voidRound(deployment, round.id);
        }
      } catch (error) {
        onError(error, voidKey(deployment, round.id));
      }
    }

    const retry = hasJustRetried ? undefined : await settle(true);
    hasJustRetried = retry !== undefined;
    if (retry) return retry;

    for (const request of openRequests) {
      const action = await prepareRequest(request, isDelayed);
      if (action) return action;
    }

    // Without one of the markets nobody knows which starts are taken, and a second round could not be taken back.
    if (!series || markets.length < deployments.length) return undefined;
    const { hour } = roundTemplates;
    const isTaken = (start: bigint) =>
      markets.some(({ rounds }) => findRound(rounds, start, hour.duration) !== undefined);
    const start = nextSeriesStart(time, series.lastStart, isTaken);
    if (start === undefined || isDelayed(openKey(current, start, hour.duration))) return undefined;
    return openRound(current, start, hour);

    async function readMarkets(blockNumber: bigint): Promise<Market[]> {
      const results = await Promise.allSettled(
        deployments.map((deployment) => readRounds(deployment, blockNumber, time)),
      );
      const errors: unknown[] = [];
      const read: Market[] = [];
      for (const [index, result] of results.entries()) {
        const deployment = deployments[index];
        if (!deployment) continue;
        reportUnreadable(deployment, result.status === "rejected");
        if (result.status === "fulfilled") {
          read.push({ deployment, rounds: result.value });
          reportLate(deployment, result.value, time);
        } else {
          errors.push(result.reason);
          onError(result.reason, deployment.market);
        }
      }
      if (errors.length > 0 && read.length === 0) {
        throw new AggregateError(errors, "The rounds of no market could be read");
      }
      return read;
    }
  };

  async function readRounds(
    deployment: Deployment,
    blockNumber: bigint,
    time: bigint,
  ): Promise<Round[]> {
    const known = closed.get(deployment.market) ?? new Map<bigint, Round>();
    closed.set(deployment.market, known);
    const count = await reader.roundCount(deployment, blockNumber);
    const ids = Array.from({ length: Number(count) }, (_, index) => BigInt(index + 1));
    const read = await reader.rounds(
      deployment,
      ids.filter((id) => !known.has(id)),
      blockNumber,
    );
    for (const round of read) {
      const { status } = round;
      const isClosed = status === RoundStatus.Settled || status === RoundStatus.Voided;
      if (isClosed) {
        voidCheck.forget(deployment, round);
        triedAt.delete(settleKey(deployment, round.id));
      }
      if (isFinal(`${deployment.market} ${round.id}`, isClosed, time)) known.set(round.id, round);
    }
    return [...known.values(), ...read.filter(({ id }) => !known.has(id))];
  }

  /** While it lasts, the series opens nothing. */
  function reportUnreadable({ market }: Deployment, hasFailed: boolean): void {
    if (hasFailed) unreadable.set(market, unreadable.get(market) ?? now());
    else unreadable.delete(market);
    const since = unreadable.get(market);
    const isOpen = since !== undefined && now() - since >= UNREADABLE_AFTER_MS;
    reportProblem("market_unreadable", market, isOpen);
  }

  function reportLate(deployment: Deployment, rounds: Round[], time: bigint): void {
    for (const { id, status, end } of rounds) {
      const isLate = status === RoundStatus.Open && time >= end + SETTLEMENT_LATE_S;
      reportProblem("settlement_late", `${deployment.market} round ${id}`, isLate);
    }
  }

  /** Nothing while a price is missing: the loop `prices` gets it and reports the reason. */
  async function prepareSettlement(
    deployment: Deployment,
    round: Round,
    blockNumber: bigint,
  ): Promise<RoundAction | undefined> {
    const start = loadPrices(deployment, round, "start");
    const end = loadPrices(deployment, round, "end");
    if (!start || !end) return undefined;
    const key = settleKey(deployment, round.id);
    try {
      const fee = await settlementFee(deployment, { start, end }, blockNumber);
      notBefore.delete(key);
      return settleRound(deployment, round.id, { start, end, fee });
    } catch (error) {
      // Another round may still be settled, and the next one opened.
      notBefore.set(key, now() + PREPARE_RETRY_MS);
      onError(error, key);
      return undefined;
    }
  }

  /**
   * Finishes the requests whose outcome this reading shows: the round is there, or the start has passed. Returns the ones
   * that can still be opened.
   */
  function reconcileRequests(markets: Market[], time: bigint): OpenRequest[] {
    return requests.queued().flatMap((request): OpenRequest[] => {
      const { id, chainId, start } = request;
      const finish = (result: RequestResult) => {
        requests.finish(id, result);
        return [];
      };
      const deployment = deployments.find(
        (item) => item.chainId === chainId && item.market === request.market,
      );
      if (!deployment) {
        return finish({ state: "failed", reason: "the worker does not watch this market" });
      }
      // Not read in this step. The next one tries again, also after the start: the round may exist, opened by an earlier
      // process, and only a reading can tell.
      const rounds = markets.find((market) => market.deployment === deployment)?.rounds;
      if (!rounds) return [];

      try {
        const template = roundTemplates[parseTemplate(request.template)];
        // Before the time: the round may have been opened just before its start.
        const existing = findRound(rounds, start, template.duration);
        if (existing) return finish({ state: "done", roundId: existing.id });
        if (time >= start) return finish({ state: "failed", reason: "the start has passed" });
        return [{ request, deployment, template }];
      } catch (error) {
        onError(error, `request ${id}`);
        return [];
      }
    });
  }

  /** Opens a requested round, or fails the request when the deployment is wrong. */
  async function prepareRequest(
    { request: { id, start }, deployment, template }: OpenRequest,
    isDelayed: (actionKey: string) => boolean,
  ): Promise<RoundAction | undefined> {
    // Its contract was missing when the worker started. The request waits until it is found, or until the start.
    if (!watched.includes(deployment)) return undefined;
    try {
      const mistakes = await findMistakes(deployment);
      if (mistakes.length > 0) {
        requests.finish(id, { state: "failed", reason: mistakes.join(". ") });
        return undefined;
      }
      if (isDelayed(openKey(deployment, start, template.duration))) return undefined;
      return openRound(deployment, start, template);
    } catch (error) {
      onError(error, `request ${id}`);
      return undefined;
    }
  }
}

function findRound(rounds: Round[], start: bigint, duration: number): Round | undefined {
  return rounds.find((round) => round.start === start && round.end === start + BigInt(duration));
}
