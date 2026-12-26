import { type Deployment, RoundStatus } from "@youknow/shared";
import { createFinality } from "#/platform/chain/finality";
import type { Entry, Round, RoundReader } from "#/platform/chain/read-rounds";

/** A wallet looks for work more often than new work appears. After a look that found none, wait this long. */
const PAUSE_MS = 3_000;

export type ClosedEntry = { deployment: Deployment; entry: Entry; round: Round };

export type EntryLook = {
  /** Every unfinished entry whose round is settled or voided at this block. Empty during a pause. */
  look: (blockNumber: bigint) => Promise<ClosedEntry[]>;
  /**
   * This entry needs nothing more. Say so after every look: when it has been true for 5 minutes, the entry is not read
   * again until a restart. A chain reorganization can undo a new payout.
   */
  finish: (item: ClosedEntry) => void;
  /** Whoever chooses last says whether there was something to send. */
  setIdle: (isIdle: boolean) => void;
};

/** Reads the entries of all markets once for everyone who chooses actions for the same wallet. */
export function createEntryLook(deps: {
  reader: RoundReader;
  deployments: Deployment[];
  /** Called when one market fails and the work goes on with the others. */
  onError: (error: unknown, subject: string) => void;
  now: () => number;
}): EntryLook {
  const { reader, deployments, onError, now } = deps;
  /** What does not change any more, not even in a chain reorganization. */
  const closed = new Map<Deployment, { rounds: Map<bigint, Round>; finished: Set<bigint> }>();
  /** What `finish` was called for since the last look. */
  const finishing = new Set<Entry>();
  const isFinal = createFinality<string>();
  let last: { found: ClosedEntry[]; blockNumber: bigint; at: number } | undefined;
  let isIdle = false;

  const knownOf = (deployment: Deployment) => {
    const known = closed.get(deployment) ?? { rounds: new Map(), finished: new Set() };
    closed.set(deployment, known);
    return known;
  };

  async function lookAt(deployment: Deployment, blockNumber: bigint): Promise<ClosedEntry[]> {
    const known = knownOf(deployment);
    const time = BigInt(Math.floor(now() / 1_000));
    const [roundCount, entryCount] = await Promise.all([
      reader.roundCount(deployment, blockNumber),
      reader.entryCount(deployment, blockNumber),
    ]);
    const [rounds, entries] = await Promise.all([
      reader.rounds(deployment, idsExcept(roundCount, known.rounds), blockNumber),
      reader.entries(deployment, idsExcept(entryCount, known.finished), blockNumber),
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
      return round ? [{ deployment, entry, round }] : [];
    });
  }

  return {
    look: async (blockNumber) => {
      if (last?.blockNumber === blockNumber) return last.found;
      if (last && isIdle && now() - last.at < PAUSE_MS) return [];

      const lastLookAt = BigInt(Math.floor((last?.at ?? 0) / 1_000));
      for (const { deployment, entry } of last?.found ?? []) {
        const key = `${deployment.market} entry ${entry.id}`;
        if (isFinal(key, finishing.has(entry), lastLookAt))
          knownOf(deployment).finished.add(entry.id);
      }
      finishing.clear();

      const results = await Promise.allSettled(
        deployments.map((deployment) => lookAt(deployment, blockNumber)),
      );
      const found: ClosedEntry[] = [];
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
      last = { found, blockNumber, at: now() };
      return found;
    },
    finish: ({ entry }) => void finishing.add(entry),
    setIdle: (value) => {
      isIdle = value;
    },
  };
}

function idsExcept(count: bigint, known: { has: (id: bigint) => boolean }): bigint[] {
  return Array.from({ length: Number(count) }, (_, index) => BigInt(index + 1)).filter(
    (id) => !known.has(id),
  );
}
