import { expect, it } from "vitest";
import { createFinality } from "./finality";

it("is final after 5 minutes without a reading that says otherwise", () => {
  const isFinal = createFinality<string>();
  expect(isFinal("round 1", true, 1_000n)).toBe(false);
  expect(isFinal("round 1", true, 1_299n)).toBe(false);
  // A reorganization: the round is open again.
  expect(isFinal("round 1", false, 1_300n)).toBe(false);
  expect(isFinal("round 1", true, 1_301n)).toBe(false);
  expect(isFinal("round 2", true, 1_600n)).toBe(false);
  expect(isFinal("round 1", true, 1_601n)).toBe(true);
});
