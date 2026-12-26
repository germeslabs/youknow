import { checkPrices, type Hex, MAX_DELAY_S } from "../domain/price-set";
import { isMissing } from "../domain/retries";
import type { PriceServer } from "../ports/price-server";

/** An older price does not show that the server has this feed now. */
const CURRENT_S = 60;

export type Evidence =
  | { kind: "found"; data: Hex[] }
  | { kind: "none" | "late" | "unclear" | "unknown" };

/** What the price server says now about one boundary of a round. The kinds are in `PriceEvidence` of the rounds. */
export function createEvidenceFinder(server: PriceServer) {
  return async (feeds: readonly Hex[], second: number, time: number): Promise<Evidence> => {
    // At the same time: a missing price means something only if the server has these feeds now.
    const [answer, latest] = await Promise.all([
      server.pricesAt(feeds, second),
      server.latestTimes(feeds),
    ]);
    if (answer.kind === "not found") {
      // The price may still come. A round can have a void delay of only a minute.
      if (!isMissing(answer.kind, time - second)) return { kind: "unknown" };
      const hasAll = feeds.every((feed) => {
        const publishTime = latest?.get(feed.toLowerCase());
        return publishTime !== undefined && time - publishTime <= CURRENT_S;
      });
      return { kind: hasAll ? "none" : "unclear" };
    }
    if (answer.kind !== "prices" || checkPrices(answer.prices, feeds, second) === "wrong answer") {
      return { kind: "unknown" };
    }
    const asked = new Set(feeds.map((feed) => feed.toLowerCase()));
    const isLate = answer.prices.some(
      ({ feed, publishTime }) => asked.has(feed) && publishTime > second + MAX_DELAY_S,
    );
    return isLate ? { kind: "late" } : { kind: "found", data: answer.data };
  };
}
