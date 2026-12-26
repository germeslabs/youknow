import type { Hex, PriceSet } from "../domain/price-set";

export type PriceAnswer =
  | ({ kind: "prices" } & PriceSet)
  | { kind: "not found" }
  /** The key is missing, expired or not allowed for one of the feeds. */
  | { kind: "key rejected"; reason: string }
  /** A limit, an outage, a timeout or an answer that makes no sense. */
  | { kind: "unavailable"; reason: string };

export type PriceServer = {
  /** The first price of each feed at or after this second. Never rejects, and no reason holds the key. */
  pricesAt: (feeds: readonly Hex[], second: number) => Promise<PriceAnswer>;
  /**
   * When the newest price of each feed was published, in seconds since 1970, by feed id in lowercase. Nothing when the
   * server gives no useful answer. Never rejects.
   */
  latestTimes: (feeds: readonly Hex[]) => Promise<Map<string, number> | undefined>;
};
