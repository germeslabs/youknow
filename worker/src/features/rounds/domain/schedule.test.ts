import { expect, it } from "vitest";
import { nextSeriesStart } from "./schedule";

const HOUR = 3_600n;
const ten = 10n * HOUR;
const never = 1_000n * HOUR;
const next = (now: bigint, taken: bigint[] = [], last = never) =>
  nextSeriesStart(now, last, (start) => taken.includes(start));

it("opens the round of the next hour when the current one starts", () => {
  expect(next(ten - 1n, [ten])).toBeUndefined();
  expect(next(ten, [ten])).toBe(ten + HOUR);
});

it("skips an hour that starts in less than 10 minutes", () => {
  expect(next(ten - 600n)).toBe(ten);
  expect(next(ten - 599n)).toBe(ten + HOUR);
  expect(next(ten - 599n, [ten + HOUR])).toBeUndefined();
});

it("never keeps two rounds open for the last minutes of an hour", () => {
  expect(next(ten - 300n, [ten])).toBeUndefined();
});

it("opens nothing after the last start", () => {
  expect(next(ten, [], ten + HOUR)).toBe(ten + HOUR);
  expect(next(ten + HOUR, [], ten + HOUR)).toBeUndefined();
  expect(next(ten - 1n, [], ten)).toBeUndefined();
});
