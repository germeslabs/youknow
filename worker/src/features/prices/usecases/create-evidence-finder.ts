import { checkPrices, type Hex, MAX_DELAY_S } from "../domain/price-set";
import type { PriceServer } from "../ports/price-server";

/** An older price does not show that the server has this feed now. */
const CURRENT_S = 60;
/** The control questions: so long before the boundary, and so long before now. */
const BEFORE_BOUNDARY_S = 3_600;
const BEFORE_NOW_S = 600;

export type Evidence =
  | { kind: "found"; data: Hex[] }
  | { kind: "none" | "late" | "unclear" | "unknown" };

/** What the price server says now about one boundary of a round. The kinds are in `PriceEvidence` of the rounds. */
export function createEvidenceFinder(server: PriceServer) {
  return async (feeds: readonly Hex[], second: number, time: number): Promise<Evidence> => {
    // Old prices can come from another service than the current ones, and it can have stopped before the boundary. So a
    // missing price means something only if the server finds others on both sides of it.
    const later = time - BEFORE_NOW_S;
    const hasPrices = async (control: number) => {
      const answer = await server.pricesAt(feeds, control);
      return (
        answer.kind === "prices" && checkPrices(answer.prices, feeds, control) !== "wrong answer"
      );
    };
    // At the same time, so that a slow server cannot hold the step for long.
    const [answer, latest, hasEarlier, hasLater] = await Promise.all([
      server.pricesAt(feeds, second),
      server.latestTimes(feeds),
      hasPrices(second - BEFORE_BOUNDARY_S),
      hasPrices(later),
    ]);
    if (answer.kind === "not found") {
      // The price may still come. A round can have a void delay of only a minute.
      if (later <= second) return { kind: "unknown" };
      const hasAll = feeds.every((feed) => {
        const publishTime = latest?.get(feed.toLowerCase());
        return publishTime !== undefined && time - publishTime <= CURRENT_S;
      });
      return { kind: hasAll && hasEarlier && hasLater ? "none" : "unclear" };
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
