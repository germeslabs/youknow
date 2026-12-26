import { EntryStatus, RoundStatus } from "@youknow/shared";
import { markUnrevealed, type RoundAction } from "../domain/action";
import { revealDeadline } from "../domain/reveal";
import type { ClosedEntry, EntryLook } from "./create-entry-look";

/**
 * Chooses the next entry that nobody has revealed in time, to give it the worst score. Otherwise a bad forecast that
 * nobody bought would stay out of the rating. The least urgent work of the organizer.
 */
export function createMarks({ entries }: { entries: EntryLook }) {
  return async function chooseAction(state: {
    block: { number: bigint; timestampMs: number };
    isDelayed: (actionKey: string) => boolean;
  }): Promise<RoundAction | undefined> {
    const { block, isDelayed } = state;
    const time = BigInt(Math.floor(block.timestampMs / 1_000));
    const found = await entries.look(block.number);
    for (const item of found) if (!needsScore(item)) entries.finish(item);
    const action = found
      .filter((item) => needsScore(item) && time >= revealDeadline(item.round))
      .map(({ deployment, entry }) => markUnrevealed(deployment, entry.id))
      .find(({ key }) => !isDelayed(key));
    entries.setIdle(action === undefined);
    return action;
  };
}

/** In a voided round nobody gets a score, and the contract refuses to mark. */
function needsScore({ entry, round }: ClosedEntry): boolean {
  return entry.status === EntryStatus.Committed && round.status === RoundStatus.Settled;
}
