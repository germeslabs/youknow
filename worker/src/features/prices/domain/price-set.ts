export type Hex = `0x${string}`;

export type Boundary = "start" | "end";

/** The first price of one feed at or after the requested second, as the price server describes it. */
export type FeedPrice = {
  feed: Hex;
  price: bigint;
  /** Seconds since 1970. */
  publishTime: number;
  prevPublishTime: number;
};

export type PriceSet = {
  /** The signed prices: `startData` or `endData` of `settleRound`. */
  data: Hex[];
  prices: FeedPrice[];
};

/** `maxDelay` of the price source. The contract accepts no price that came later. */
export const MAX_DELAY_S = 60;

/**
 * What the contract will say to these prices. `unusable`: this is the right price, and the contract refuses it.
 * `wrong answer`: a price is missing or belongs to another second, which says nothing about the right one.
 */
export function checkPrices(
  prices: readonly FeedPrice[],
  feeds: readonly Hex[],
  second: number,
): "usable" | "unusable" | "wrong answer" {
  const found = feeds.map((feed) => prices.find((price) => price.feed === feed.toLowerCase()));
  const isFirst = (price: FeedPrice | undefined): price is FeedPrice =>
    price !== undefined && price.prevPublishTime < second && second <= price.publishTime;
  if (!found.every(isFirst)) return "wrong answer";
  const isUsable = found.every(
    ({ price, publishTime }) => price > 0n && publishTime <= second + MAX_DELAY_S,
  );
  return isUsable ? "usable" : "unusable";
}
