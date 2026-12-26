import type { Deployment } from "@youknow/shared";
import type { MarketEvent } from "../domain/event";
import type { BlockRange } from "./event-source";

export type EventStore = {
  /** `blockNumber` is the last block whose events are stored. */
  loadCursor: (
    deployment: Deployment,
  ) => { blockNumber: number; caughtUpTo: number | null } | undefined;
  /**
   * Replaces the stored events of the range and moves the cursor to its end, never back. All of it or nothing. Throws
   * when the cursor is no longer at `expectedCursor`: somebody deleted the rows, and the history must be read again.
   */
  replaceEvents: (
    deployment: Deployment,
    range: BlockRange,
    events: MarketEvent[],
    expectedCursor: number | undefined,
  ) => void;
  /** Records that everything up to a block of this time is stored. Never moves back. */
  saveCaughtUp: (deployment: Deployment, time: number) => void;
};
