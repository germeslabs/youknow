import { expect, it } from "vitest";
import { checkPrices, type FeedPrice } from "./price-set";

const eth = `0x${"e".repeat(64)}` as const;
const sol = `0x${"5".repeat(64)}` as const;
const price = (changes: Partial<FeedPrice> = {}): FeedPrice => ({
  feed: eth,
  price: 1n,
  publishTime: 1_000,
  prevPublishTime: 999,
  ...changes,
});
const check = (changes: Partial<FeedPrice>) => checkPrices([price(changes)], [eth], 1_000);

it("accepts only the first price of the last 60 seconds, as the contract does", () => {
  expect(check({})).toBe("usable");
  expect(check({ publishTime: 1_060 })).toBe("usable");
  expect(check({ publishTime: 1_061 })).toBe("unusable");
  expect(check({ price: 0n })).toBe("unusable");
});

it("does not take a price of another second for an unusable one", () => {
  expect(check({ publishTime: 999, prevPublishTime: 998 })).toBe("wrong answer");
  expect(check({ publishTime: 1_001, prevPublishTime: 1_000 })).toBe("wrong answer");
});

it("wants every feed of the round", () => {
  expect(checkPrices([price()], [eth, sol], 1_000)).toBe("wrong answer");
  expect(checkPrices([price({ feed: sol }), price()], [eth, sol], 1_000)).toBe("usable");
});
