import { type Deployment, RoundStatus } from "@youknow/shared";
import { createFinality } from "#/platform/chain/finality";
import type { Entry, Round, RoundReader } from "#/platform/chain/read-rounds";

/** A wallet looks for work more often than new work appears. After a look that found none, wait this long. */
const PAUSE_MS = 3_000;

export type ClosedEntry = { deployment: Deployment; entry: Entry; round: Round };

type Block = { number: bigint; timestampMs: number };

export type EntryLook = {
  /**
   * Every unfinished entry whose round is settled or voided at this block. Empty during a pause. Reads once for the same
   * `block` object, which lives for one step. A block with the same number in a later step can be another one, because a
   * chain reorganization may have replaced it and opened a settled round again.
   * The watch uses onRead to distinguish a confirmed absence from a failed read in this step.
   */
  look: (block: Block, onRead?: (deployment: Deployment) => void) => Promise<ClosedEntry[]>;
  /**
   * The entries of the last look that need nothing more. An entry left out needs work again. When an entry has been in
   * every list for 5 minutes, it is not read again until a restart. A chain reorganization can undo a new payout.
   * Do not call it when the entries were not checked, for example because a payment was sent first. Such a look says
   * nothing about them, so it does not start the 5 minutes again.
   */
  finish: (items: readonly ClosedEntry[]) => void;
  /** Whoever chooses last says whether there was something to send. */
  setIdle: (isIdle: boolean) => void;
};

/** Reads the entries of all markets once for everyone who chooses actions for the same wallet. */
export function createEntryLook(deps: {
  reader: RoundReader;
  deployments: Deployment[];
  /** Called when one market fails and the work goes on with the others. */
  onError: (error: unknown, subject: string) => void;
  /** Milliseconds since 1970. Only for the pause. */
  now: () => number;
}): EntryLook {
  const { reader, deployments, onError, now } = deps;
  /** What does not change any more, not even in a chain reorganization. */
  const closed = new Map<Deployment, { rounds: Map<bigint, Round>; finished: Set<bigint> }>();
  /** The list of `finish` since the last look. Undefined when nobody has checked the entries. */
  let finishing: ReadonlySet<Entry> | undefined;
  const isFinal = createFinality<string>();
  let last: { found: ClosedEntry[]; block: Block; at: number } | undefined;
  let isIdle = false;
  /** The last call of `look` gave nothing because of the pause, so its caller has checked nothing. */
  let isPaused = false;

  const knownOf = (deployment: Deployment) => {
    const known = closed.get(deployment) ?? { rounds: new Map(), finished: new Set() };
    closed.set(deployment, known);
    return known;
  };

  async function lookAt(deployment: Deployment, block: Block): Promise<ClosedEntry[]> {
    const blockNumber = block.number;
    const known = knownOf(deployment);
    const time = secondsOf(block);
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
      if (round) return [{ deployment, entry, round }];
      // Open, perhaps again after a reorganization. Then what was seen before does not count for the 5 minutes.
      isFinal(entryKey(deployment, entry), false, time);
      return [];
    });
  }

  return {
    look: async (block, onRead) => {
      if (last?.block === block) return last.found;
      isPaused = last !== undefined && isIdle && now() - last.at < PAUSE_MS;
      if (isPaused) return [];

      if (last && finishing) {
        const lastTime = secondsOf(last.block);
        for (const { deployment, entry } of last.found) {
          if (isFinal(entryKey(deployment, entry), finishing.has(entry), lastTime)) {
            knownOf(deployment).finished.add(entry.id);
          }
        }
      }
      finishing = undefined;

      // Discovery can add markets while these requests are pending. Only count the ones we actually asked.
      const markets = [...deployments];
      const results = await Promise.allSettled(
        markets.map((deployment) => lookAt(deployment, block)),
      );
      const found: ClosedEntry[] = [];
      const errors: unknown[] = [];
      for (const [index, result] of results.entries()) {
        const deployment = markets[index];
        if (result.status === "fulfilled") {
          if (deployment) onRead?.(deployment);
          found.push(...result.value);
          continue;
        }
        errors.push(result.reason);
        onError(result.reason, deployment?.market ?? "");
      }
      if (errors.length > 0 && errors.length === markets.length) {
        throw new AggregateError(errors, "The entries of no market could be read");
      }
      last = { found, block, at: now() };
      return found;
    },
    finish: (items) => {
      if (isPaused) return;
      finishing = new Set(items.map(({ entry }) => entry));
    },
    setIdle: (value) => {
      isIdle = value;
    },
  };
}

const entryKey = ({ market }: Deployment, { id }: Entry) => `${market} entry ${id}`;

/** Block time, not the clock of the server: a slow chain has not made a block final yet. */
const secondsOf = ({ timestampMs }: Block) => BigInt(Math.floor(timestampMs / 1_000));

function idsExcept(count: bigint, known: { has: (id: bigint) => boolean }): bigint[] {
  return Array.from({ length: Number(count) }, (_, index) => BigInt(index + 1)).filter(
    (id) => !known.has(id),
  );
}
