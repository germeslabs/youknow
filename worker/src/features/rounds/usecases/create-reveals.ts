import { belongsToEntry, type Deployment, EntryStatus, RoundStatus } from "@youknow/shared";
import type { Entry, Round } from "#/platform/chain/read-rounds";
import { revealForecast, revealKey, type RoundAction } from "../domain/action";
import { byUrgency, isAtRisk, isUrgent, revealDeadline } from "../domain/reveal";
import type { Forecasts } from "../ports/forecasts";
import type { ClosedEntry, EntryLook } from "./create-entry-look";

type State = {
  block: { number: bigint; timestampMs: number };
  isDelayed: (actionKey: string) => boolean;
};

/**
 * Chooses the next forecast to reveal. Every entry with a forecast on the server is revealed, also those nobody bought:
 * otherwise the rating would count them as −160%. `urgent` offers only those whose window is almost over.
 */
export function createReveals(deps: {
  entries: EntryLook;
  forecasts: Forecasts;
  reportProblem: (
    code: "forecast_missing" | "reveal_at_risk",
    subject: string,
    isOpen: boolean,
  ) => void;
  /** Called once for an entry nobody bought and that cannot be revealed. A sold one is a problem. */
  onSkipped: (subject: string, reason: string) => void;
  /** Called when one entry fails and the work goes on with the others. */
  onError: (error: unknown, subject: string) => void;
}) {
  const { entries, forecasts, reportProblem, onSkipped, onError } = deps;
  const skipped = new Set<string>();

  const choose =
    (isWanted: (round: Round, time: bigint) => boolean) =>
    async ({ block, isDelayed }: State): Promise<RoundAction | undefined> => {
      const time = BigInt(Math.floor(block.timestampMs / 1_000));
      const found = await entries.look(block.number);
      const open = found.filter((item) => canReveal(item, time)).toSorted(byUrgency);
      for (const { deployment, entry, round } of open) {
        const key = revealKey(deployment, entry.id);
        if (!isWanted(round, time) || isDelayed(key)) continue;
        const forecast = findForecast(deployment, entry, round);
        if (!forecast) continue;
        entries.setIdle(false);
        return revealForecast(deployment, entry.id, forecast);
      }
      return undefined;
    };

  return { urgent: choose(isUrgent), all: choose(() => true) };

  /** Never before the settlement: the call holds the forecast, and the node sees it. */
  function canReveal({ deployment, entry, round }: ClosedEntry, time: bigint): boolean {
    const isOpen =
      entry.status === EntryStatus.Committed &&
      round.status === RoundStatus.Settled &&
      time < revealDeadline(round);
    const subject = subjectOf(deployment, entry);
    const isInDanger = isOpen && entry.sold > 0n && isAtRisk(round, time);
    reportProblem("reveal_at_risk", subject, isInDanger);
    if (!isOpen) reportProblem("forecast_missing", subject, false);
    return isOpen;
  }

  /** Nothing when the server cannot reveal this entry. The seller still can. */
  function findForecast(deployment: Deployment, entry: Entry, round: Round) {
    const subject = subjectOf(deployment, entry);
    try {
      const forecast = forecasts.find(deployment, entry.commitHash);
      let reason: string | undefined;
      // The contract accepts a copied hash. Looking at the hash alone would publish somebody else's forecast.
      if (!forecast || !belongsToEntry(forecast, entry)) reason = "no matching forecast";
      else if (forecast.probs.length !== round.assets.length) reason = "a wrong number of assets";
      const isSold = entry.sold > 0n;
      reportProblem("forecast_missing", subject, isSold && reason !== undefined);
      if (!reason) return forecast;
      if (!isSold && !skipped.has(subject)) onSkipped(subject, reason);
      skipped.add(subject);
    } catch (error) {
      if (!skipped.has(subject)) onError(error, subject);
      skipped.add(subject);
      reportProblem("forecast_missing", subject, entry.sold > 0n);
    }
    return undefined;
  }
}

const subjectOf = ({ market }: Deployment, { id }: Entry) => `${market} entry ${id}`;
