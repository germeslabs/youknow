import type { Deployment } from "@youknow/shared";
import type { Entry, Round } from "#/platform/chain/read-rounds";
import { revealForecast, revealKey, type RoundAction } from "../domain/action";
import { byUrgency, canReveal, isUrgent } from "../domain/reveal";
import type { Forecasts } from "../ports/forecasts";
import type { ClosedEntry, EntryLook } from "./create-entry-look";
import { matchForecast } from "./match-forecast";

type State = {
  block: { number: bigint; timestampMs: number };
  isDelayed: (actionKey: string) => boolean;
};

/**
 * Chooses the next forecast to reveal. Every entry with a forecast on the server is revealed, also those nobody bought:
 * otherwise the rating would count them as −160%. `urgent` offers only those whose window is almost over. Problems are
 * reported by `createRevealWatch`, because nobody asks for the next action while a transaction is pending.
 */
export function createReveals(deps: {
  entries: EntryLook;
  forecasts: Forecasts;
  /** Called once for an entry nobody bought and that cannot be revealed. A sold one is a problem. */
  onSkipped: (subject: string, reason: string) => void;
  /** Called when one entry fails and the work goes on with the others. */
  onError: (error: unknown, subject: string) => void;
}) {
  const { entries, forecasts, onSkipped, onError } = deps;
  const skipped = new Set<string>();

  const choose =
    (isWanted: (round: Round, time: bigint) => boolean) =>
    async ({ block, isDelayed }: State): Promise<RoundAction | undefined> => {
      const time = BigInt(Math.floor(block.timestampMs / 1_000));
      const found = await entries.look(block);
      const open = found.filter((item) => canReveal(item, time)).toSorted(byUrgency);
      for (const item of open) {
        const { deployment, entry, round } = item;
        if (!isWanted(round, time) || isDelayed(revealKey(deployment, entry.id))) continue;
        const forecast = findForecast(item);
        if (!forecast) continue;
        entries.setIdle(false);
        return revealForecast(deployment, entry.id, forecast);
      }
      return undefined;
    };

  const chooseAny = choose(() => true);
  return {
    urgent: choose(isUrgent),
    all: async (state: State) => {
      const action = await chooseAny(state);
      entries.setIdle(action === undefined);
      return action;
    },
  };

  function findForecast(item: ClosedEntry) {
    const subject = subjectOf(item.deployment, item.entry);
    try {
      const match = matchForecast(forecasts, item);
      if ("forecast" in match) return match.forecast;
      if (item.entry.sold === 0n && !skipped.has(subject)) onSkipped(subject, match.reason);
    } catch (error) {
      if (!skipped.has(subject)) onError(error, subject);
    }
    skipped.add(subject);
    return undefined;
  }
}

const subjectOf = ({ market }: Deployment, { id }: Entry) => `${market} entry ${id}`;
