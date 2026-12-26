import { belongsToEntry, type Deployment, EntryStatus, RoundStatus } from "@youknow/shared";
import { createFinality } from "#/platform/chain/finality";
import type { Entry, Round, RoundReader } from "#/platform/chain/read-rounds";
import { revealForecast, revealKey, type RoundAction } from "../domain/action";
import { byUrgency, isAtRisk, isUrgent, revealDeadline, type Unrevealed } from "../domain/reveal";
import type { Forecasts } from "../ports/forecasts";

/** The relayer looks for work every second. That is too often to read every entry when there was nothing to send. */
const LOOK_EVERY_MS = 3_000;

type State = {
  block: { number: bigint; timestampMs: number };
  isDelayed: (actionKey: string) => boolean;
};
type Found = Unrevealed & { deployment: Deployment };
type Known = { rounds: Map<bigint, Round>; entries: Map<bigint, Entry> };

/**
 * Chooses the next forecast to reveal. Every entry with a forecast on the server is revealed, also those nobody bought:
 * otherwise the rating would count them as −160%. `urgent` offers only those whose window is almost over.
 */
export function createReveals(deps: {
  reader: RoundReader;
  forecasts: Forecasts;
  deployments: Deployment[];
  reportProblem: (
    code: "forecast_missing" | "reveal_at_risk",
    subject: string,
    isOpen: boolean,
  ) => void;
  /** Called once for an entry nobody bought and that cannot be revealed. A sold one is a problem. */
  onSkipped: (subject: string, reason: string) => void;
  /** Called when one market or entry fails and the work goes on with the others. */
  onError: (error: unknown, subject: string) => void;
  now: () => number;
}) {
  const { reader, forecasts, deployments, reportProblem, onSkipped, onError, now } = deps;
  /** What does not change any more, not even in a chain reorganization: closed rounds, and entries that have a score or can never get one from us. */
  const closed = new Map<Deployment, Known>();
  const isFinal = createFinality<string>();
  const skipped = new Set<string>();
  let last: { found: Found[]; blockNumber: bigint; at: number } | undefined;
  let wasIdle = false;

  const choose =
    (isWanted: (round: Round, time: bigint) => boolean) =>
    async ({ block, isDelayed }: State): Promise<RoundAction | undefined> => {
      const time = BigInt(Math.floor(block.timestampMs / 1_000));
      for (const { deployment, entry, round } of await look(block.number, time)) {
        const key = revealKey(deployment, entry.id);
        if (time >= revealDeadline(round) || !isWanted(round, time) || isDelayed(key)) continue;
        const forecast = findForecast(deployment, entry, round);
        if (forecast) return revealForecast(deployment, entry.id, forecast);
      }
      return undefined;
    };

  const chooseAny = choose(() => true);
  return {
    urgent: choose(isUrgent),
    all: async (state: State) => {
      const action = await chooseAny(state);
      wasIdle = action === undefined;
      return action;
    },
  };

  /** Everything that can be revealed. Read again at every new block, or every 3 seconds while there is nothing to send. */
  async function look(blockNumber: bigint, time: bigint): Promise<Found[]> {
    if (last?.blockNumber === blockNumber) return last.found;
    if (last && wasIdle && now() - last.at < LOOK_EVERY_MS) return last.found;

    const results = await Promise.allSettled(
      deployments.map((deployment) => lookAt(deployment, blockNumber, time)),
    );
    const found: Found[] = [];
    const errors: unknown[] = [];
    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled") {
        found.push(...result.value);
        continue;
      }
      errors.push(result.reason);
      onError(result.reason, deployments[index]?.market ?? "");
    }
    if (errors.length > 0 && errors.length === deployments.length) {
      throw new AggregateError(errors, "The entries of no market could be read");
    }
    last = { found: found.toSorted(byUrgency), blockNumber, at: now() };
    return last.found;
  }

  async function lookAt(
    deployment: Deployment,
    blockNumber: bigint,
    time: bigint,
  ): Promise<Found[]> {
    const known = closed.get(deployment) ?? { rounds: new Map(), entries: new Map() };
    closed.set(deployment, known);
    const [roundCount, entryCount] = await Promise.all([
      reader.roundCount(deployment, blockNumber),
      reader.entryCount(deployment, blockNumber),
    ]);
    const [rounds, entries] = await Promise.all([
      reader.rounds(deployment, idsExcept(roundCount, known.rounds), blockNumber),
      reader.entries(deployment, idsExcept(entryCount, known.entries), blockNumber),
    ]);
    const closedNow = new Map(known.rounds);
    for (const round of rounds) {
      const isClosed = round.status === RoundStatus.Settled || round.status === RoundStatus.Voided;
      if (isClosed) closedNow.set(round.id, round);
      if (isFinal(`${deployment.market} round ${round.id}`, isClosed, time)) {
        known.rounds.set(round.id, round);
      }
    }

    return entries.flatMap((entry) => {
      const round = closedNow.get(entry.roundId);
      // Its round is still open: never touch the forecast before the settlement.
      if (!round) return [];
      const canReveal =
        entry.status === EntryStatus.Committed &&
        round.status === RoundStatus.Settled &&
        time < revealDeadline(round);
      const subject = subjectOf(deployment, entry);
      reportProblem(
        "reveal_at_risk",
        subject,
        canReveal && entry.sold > 0n && isAtRisk(round, time),
      );
      if (isFinal(subject, !canReveal, time)) known.entries.set(entry.id, entry);
      if (canReveal) return [{ deployment, entry, round }];
      reportProblem("forecast_missing", subject, false);
      return [];
    });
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

function idsExcept(count: bigint, known: Map<bigint, unknown>): bigint[] {
  return Array.from({ length: Number(count) }, (_, index) => BigInt(index + 1)).filter(
    (id) => !known.has(id),
  );
}
