import { type Deployment, RoundStatus } from "@youknow/shared";
import { createFinality } from "#/platform/chain/finality";
import { feedsOf, type Round, type RoundReader } from "#/platform/chain/read-rounds";
import { withTimeout } from "#/platform/runtime/with-timeout";
import { type Boundary, checkPrices, type Hex } from "../domain/price-set";
import { type Failure, isMissing, priceRetryMs } from "../domain/retries";
import type { PriceAnswer, PriceServer } from "../ports/price-server";
import type { PriceKey, PriceStore } from "../ports/price-store";
import type { ReportProblemFn } from "../ports/problems";

/** All contract reads of a step together. After them comes one request to the price server, up to 15 seconds. */
const READS_TIMEOUT_MS = 8_000;
const UNAVAILABLE_AFTER_MS = 3 * 60_000;

type Waiting = {
  market: string;
  second: number;
  feeds: string;
  failures: number;
  nextAt: number;
  /** Since when the price server has given no answer that says anything. */
  unavailableSince: number | undefined;
};

type Needed = PriceKey & { second: number; feeds: Hex[]; ageS: number };

/**
 * Returns the step of the loop `prices`: it gets the signed prices for every start and end that has passed, as long as
 * the round is open. The start prices come almost a whole round before they are needed, so a bad key is noticed in time.
 */
export function createPriceCollector(deps: {
  rounds: RoundReader;
  server: PriceServer;
  store: PriceStore;
  /** Read in every step, because it can grow. */
  deployments: readonly Deployment[];
  reportProblem: ReportProblemFn;
  /** Called when one deployment fails and the step goes on with the others. */
  onError: (error: unknown, market: string) => void;
  onStored: (details: { market: string; round: string; boundary: Boundary }) => void;
  /** Milliseconds since 1970. */
  now: () => number;
}): () => Promise<void> {
  const { rounds, server, store, deployments, reportProblem, onError, onStored, now } = deps;
  /** Rounds that were settled or voided for good. They need no prices, so they are not read again until a restart. */
  const closed = new Map<string, Set<bigint>>();
  const isFinal = createFinality<string>();
  /** Boundaries that have failed at least once, by subject. */
  const waiting = new Map<string, Waiting>();

  async function readOpenRounds(deployment: Deployment): Promise<{ open: Round[]; time: bigint }> {
    const done = closed.get(deployment.market) ?? new Set();
    closed.set(deployment.market, done);
    const block = await rounds.latestBlock();
    const count = await rounds.roundCount(deployment, block.number);
    const ids = Array.from({ length: Number(count) }, (_, index) => BigInt(index + 1));
    const read = await rounds.rounds(
      deployment,
      ids.filter((id) => !done.has(id)),
      block.number,
    );
    for (const { id, status } of read) {
      const isClosed = status === RoundStatus.Settled || status === RoundStatus.Voided;
      if (isFinal(`${deployment.market} ${id}`, isClosed, block.time)) done.add(id);
    }
    return { open: read.filter(({ status }) => status === RoundStatus.Open), time: block.time };
  }

  async function collect(deployment: Deployment): Promise<void> {
    const { open, time } = await withTimeout(
      readOpenRounds(deployment),
      READS_TIMEOUT_MS,
      "reading the rounds took too long",
    );
    const needed = open
      .flatMap((round) => boundariesOf(deployment, round, time))
      .filter((item) => !store.has(item, item));

    // Settled by somebody else, voided, or stored in the meantime by a command.
    const subjects = new Set(needed.map(subjectOf));
    for (const [subject, { market }] of waiting) {
      if (market === deployment.market && !subjects.has(subject)) forget(subject);
    }
    const due = needed.filter((item) => now() >= (previousOf(item)?.nextAt ?? 0));
    // All of them, also when one fails: nothing may be written after the step has ended.
    const results = await Promise.allSettled(due.map(getPrices));
    const errors = results.flatMap((result) =>
      result.status === "rejected" ? [result.reason as unknown] : [],
    );
    if (errors.length > 0) throw new AggregateError(errors, "Some prices could not be saved");
  }

  async function getPrices(item: Needed): Promise<void> {
    const answer = await server.pricesAt(item.feeds, item.second);
    const result = judge(answer, item);
    if (typeof result === "object") return fail(item, result.failure, result.reason);
    if (answer.kind !== "prices") return;
    store.save(item, item, answer.data, now());
    forget(subjectOf(item));
    onStored({
      market: item.deployment.market,
      round: String(item.roundId),
      boundary: item.boundary,
    });
  }

  /** Nothing when a reorganization has changed the time or the feeds: that has not been asked for yet. */
  function previousOf(item: Needed): Waiting | undefined {
    const previous = waiting.get(subjectOf(item));
    const isSame = previous?.second === item.second && previous.feeds === item.feeds.join();
    return isSame ? previous : undefined;
  }

  function fail(item: Needed, failure: Failure, reason: string): void {
    const subject = subjectOf(item);
    const previous = previousOf(item);
    const failures = (previous?.failures ?? 0) + 1;
    const unavailableSince =
      failure === "unavailable" ? (previous?.unavailableSince ?? now()) : undefined;
    waiting.set(subject, {
      market: item.deployment.market,
      second: item.second,
      feeds: item.feeds.join(),
      failures,
      nextAt: now() + priceRetryMs(failure, item.ageS, failures),
      unavailableSince,
    });
    const isDown =
      unavailableSince !== undefined && now() - unavailableSince >= UNAVAILABLE_AFTER_MS;
    reportProblem("pyth_key_rejected", subject, failure === "key rejected", { reason });
    reportProblem("price_missing", subject, isMissing(failure, item.ageS), { reason });
    reportProblem("pyth_unavailable", subject, isDown, { reason });
  }

  function forget(subject: string): void {
    waiting.delete(subject);
    for (const code of ["pyth_key_rejected", "price_missing", "pyth_unavailable"] as const) {
      reportProblem(code, subject, false);
    }
  }

  return async () => {
    // A copy: the list can grow while the step waits, and then not every market in it was tried.
    const markets = [...deployments];
    const failures: { market: string; error: unknown }[] = [];
    await Promise.all(
      markets.map((deployment) =>
        collect(deployment).catch((error: unknown) => {
          failures.push({ market: deployment.market, error });
        }),
      ),
    );
    // One broken deployment must not slow down the others. When all fail, the loop has to know.
    if (failures.length > 0 && failures.length === markets.length) {
      throw new AggregateError(
        failures.map(({ error }) => error),
        "The prices of no market could be collected",
      );
    }
    for (const { error, market } of failures) onError(error, market);
  };
}

/** The start and the end of a round, as soon as each has passed. `time` is the time of the latest block. */
function boundariesOf(deployment: Deployment, round: Round, time: bigint): Needed[] {
  const { id: roundId, start, end } = round;
  const feeds = feedsOf(round);
  const boundaries = [
    { boundary: "start", at: start },
    { boundary: "end", at: end },
  ] as const;
  return boundaries
    .filter(({ at }) => time >= at)
    .map(({ boundary, at }) => ({
      deployment,
      roundId,
      boundary,
      second: Number(at),
      feeds,
      ageS: Number(time - at),
    }));
}

function subjectOf({ deployment, roundId, boundary }: PriceKey): string {
  return `${deployment.market} round ${roundId} ${boundary}`;
}

function judge(
  answer: PriceAnswer,
  { feeds, second }: Needed,
): "usable" | { failure: Failure; reason: string } {
  switch (answer.kind) {
    case "not found":
      return { failure: "not found", reason: "Hermes has no price for this time" };
    case "key rejected":
    case "unavailable":
      return { failure: answer.kind, reason: answer.reason };
    case "prices": {
      const verdict = checkPrices(answer.prices, feeds, second);
      if (verdict === "usable") return verdict;
      return verdict === "unusable"
        ? { failure: verdict, reason: "the contract would refuse this price" }
        : { failure: "unavailable", reason: "Hermes answered with other prices than requested" };
    }
  }
}
