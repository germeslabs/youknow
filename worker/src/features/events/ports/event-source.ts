import type { Deployment } from "@youknow/shared";
import type { MarketEvent } from "../domain/event";

/** Both ends belong to the range. */
export type BlockRange = { from: number; to: number };

export type EventSource = {
  /** `time` is in seconds since 1970. */
  getLatestBlock: () => Promise<{ number: number; time: number }>;
  /** Returns all events of the range or fails, never a part of them. */
  getEvents: (deployment: Deployment, range: BlockRange) => Promise<MarketEvent[]>;
};
