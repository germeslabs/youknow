import type { RoundReader } from "#/platform/chain/read-rounds";
import { withTimeout } from "#/platform/runtime/with-timeout";
import { canReveal, isAtRisk } from "../domain/reveal";
import type { Forecasts } from "../ports/forecasts";
import type { ClosedEntry, EntryLook } from "./create-entry-look";
import { matchForecast } from "./match-forecast";

/** A stopping worker waits 25 seconds for a step. */
const READS_TIMEOUT_MS = 20_000;

/**
 * Returns the step of the loop `reveal-watch`: it reports the sold entries whose seller may lose collateral. It sends
 * nothing and does not depend on the relayer queue, which can be busy with payments or wait for a pending transaction.
 */
export function createRevealWatch(deps: {
  reader: Pick<RoundReader, "latestBlock">;
  /** Not the look of a wallet: this loop runs at the same time and finishes entries earlier. */
  entries: EntryLook;
  forecasts: Forecasts;
  reportProblem: (
    code: "forecast_missing" | "reveal_at_risk",
    subject: string,
    isOpen: boolean,
  ) => void;
}): () => Promise<void> {
  const { reader, entries, forecasts, reportProblem } = deps;

  async function look() {
    const { number, time } = await reader.latestBlock();
    return { time, found: await entries.look({ number, timestampMs: Number(time) * 1_000 }) };
  }

  return async () => {
    const { time, found } = await withTimeout(
      look(),
      READS_TIMEOUT_MS,
      "reading the entries took too long",
    );
    for (const item of found) {
      const { deployment, entry, round } = item;
      const isOpen = canReveal(item, time);
      const isSold = isOpen && entry.sold > 0n;
      const subject = `${deployment.market} entry ${entry.id}`;
      reportProblem("reveal_at_risk", subject, isSold && isAtRisk(round, time));
      reportProblem("forecast_missing", subject, isSold && !hasForecast(item));
      if (!isOpen) entries.finish(item);
    }
  };

  /** The reason of a broken row is logged by `createReveals`. */
  function hasForecast(item: ClosedEntry): boolean {
    try {
      return "forecast" in matchForecast(forecasts, item);
    } catch {
      return false;
    }
  }
}
