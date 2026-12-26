import { expect, it } from "vitest";
import { isMissing, priceRetryMs } from "./retries";

it("asks often for a recent price and rarely for one that may not exist", () => {
  expect(priceRetryMs("not found", 30, 5)).toBe(3_000);
  expect(priceRetryMs("not found", 120, 5)).toBe(15_000);
  expect(isMissing("not found", 300)).toBe(false);
  expect(isMissing("not found", 301)).toBe(true);
  expect(priceRetryMs("not found", 301, 5)).toBe(300_000);
  expect(priceRetryMs("unusable", 1, 1)).toBe(300_000);
});

it("waits longer after every failure of the server, up to a minute", () => {
  const pauses = [1, 2, 3, 50].map((failures) => priceRetryMs("unavailable", 0, failures));
  expect(pauses).toEqual([3_000, 6_000, 12_000, 60_000]);
  expect(priceRetryMs("key rejected", 0, 1)).toBe(60_000);
});
