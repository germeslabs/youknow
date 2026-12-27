import type { Deployment } from "@youknow/shared";
import type { RoundReader } from "#/platform/chain/read-rounds";
import { withTimeout } from "#/platform/runtime/with-timeout";
import { canReveal, isAtRisk } from "../domain/reveal";
import type { Forecasts } from "../ports/forecasts";
import { type ClosedEntry, createEntryLook } from "./create-entry-look";
import { matchForecast } from "./match-forecast";

/** A stopping worker waits 25 seconds for a step. */
const READS_TIMEOUT_MS = 20_000;

/**
 * Returns the step of the loop `reveal-watch`: it reports the sold entries whose seller may lose collateral. It sends
 * nothing and does not depend on the relayer queue, which can be busy with payments or wait for a pending transaction.
 */
export function createRevealWatch(deps: {
  reader: RoundReader;
  /** Read in every step, because it can grow. */
  deployments: Deployment[];
  forecasts: Forecasts;
  reportProblem: (
    code: "forecast_missing" | "reveal_at_risk",
    subject: string,
    isOpen: boolean,
  ) => void;
  /** Called when one market fails and the work goes on with the others. */
  onError: (error: unknown, subject: string) => void;
  now: () => number;
}): () => Promise<void> {
  const { reader, deployments, forecasts, reportProblem, onError, now } = deps;
  // Not the look of a wallet: this loop runs at the same time and finishes entries earlier.
  const entries = createEntryLook({
    reader,
    deployments,
    onError,
    now,
  });
  /** Entries with an open problem, and their markets. */
  const alerted = new Map<string, string>();

  async function look() {
    // A timed-out read can finish during a later step. Keep its successful markets separate.
    const readMarkets = new Set<string>();
    const { number, time } = await reader.latestBlock();
    const found = await entries.look({ number, timestampMs: Number(time) * 1_000 }, ({ market }) =>
      readMarkets.add(market),
    );
    return { time, found, readMarkets };
  }

  return async () => {
    const { time, found, readMarkets } = await withTimeout(
      look(),
      READS_TIMEOUT_MS,
      "reading the entries took too long",
    );
    const subjects = new Set(found.map(subjectOf));
    // Their rounds are open again after a chain reorganization. While a market cannot be read, nobody knows.
    for (const [subject, market] of alerted) {
      if (readMarkets.has(market) && !subjects.has(subject)) report(subject, market, false, false);
    }
    for (const item of found) {
      const { deployment, entry, round } = item;
      const isOpen = canReveal(item, time);
      const isSold = isOpen && entry.sold > 0n;
      const isRisky = isSold && isAtRisk(round, time);
      report(subjectOf(item), deployment.market, isRisky, isSold && !hasForecast(item));
    }
    entries.finish(found.filter((item) => !canReveal(item, time)));
  };

  function report(subject: string, market: string, isRisky: boolean, isMissing: boolean): void {
    if (isRisky || isMissing) alerted.set(subject, market);
    else alerted.delete(subject);
    reportProblem("reveal_at_risk", subject, isRisky);
    reportProblem("forecast_missing", subject, isMissing);
  }

  /** The reason of a broken row is logged by `createReveals`. */
  function hasForecast(item: ClosedEntry): boolean {
    try {
      return "forecast" in matchForecast(forecasts, item);
    } catch {
      return false;
    }
  }
}

const subjectOf = ({ deployment, entry }: ClosedEntry) => `${deployment.market} entry ${entry.id}`;
