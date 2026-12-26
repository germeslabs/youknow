import { expect, it } from "vitest";
import { retryDelay } from "./retries";

it("grows from 5 seconds to 5 minutes, and to 15 seconds for urgent work", () => {
  expect([1, 2, 3, 20].map((count) => retryDelay(count, false))).toEqual([
    5_000, 10_000, 20_000, 300_000,
  ]);
  expect([1, 2, 3, 20].map((count) => retryDelay(count, true))).toEqual([
    5_000, 10_000, 15_000, 15_000,
  ]);
});
