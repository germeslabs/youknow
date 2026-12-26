import { expect, it } from "vitest";
import { firstFees, raisedFees } from "./fees";

const price = { baseFee: 100n, priorityFee: 10n };

it("leaves room for the base fee to double, but not above the limit", () => {
  expect(firstFees(price, 1_000n)).toEqual({ maxFeePerGas: 210n, maxPriorityFeePerGas: 10n });
  expect(firstFees(price, 150n)).toEqual({ maxFeePerGas: 150n, maxPriorityFeePerGas: 10n });
  expect(firstFees(price, 109n)).toBeUndefined();
});

it("raises both fees by at least 20%, up to the limit", () => {
  const previous = { maxFeePerGas: 210n, maxPriorityFeePerGas: 0n };

  expect(raisedFees(previous, price, 1_000n)).toEqual({
    maxFeePerGas: 253n,
    maxPriorityFeePerGas: 10n,
  });
  expect(raisedFees(previous, { baseFee: 1n, priorityFee: 0n }, 1_000n)).toEqual({
    maxFeePerGas: 253n,
    maxPriorityFeePerGas: 1n,
  });
  expect(raisedFees(previous, price, 252n)).toBeUndefined();
});
