export type Fees = { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint };

/** What the network asks for now. */
export type GasPrice = { baseFee: bigint; priorityFee: bigint };

/** Twice the base fee leaves room for it to grow. Nothing when the current price is above the limit. */
export function firstFees(price: GasPrice, limit: bigint): Fees | undefined {
  if (price.baseFee + price.priorityFee > limit) return undefined;
  const wanted = price.baseFee * 2n + price.priorityFee;
  return {
    maxFeePerGas: wanted < limit ? wanted : limit,
    maxPriorityFeePerGas: price.priorityFee,
  };
}

/**
 * Fees for another attempt with the same nonce: at least 20% more than before, because nodes refuse a replacement that
 * adds less than 10%, and not less than the current price. Nothing when that is above the limit.
 */
export function raisedFees(previous: Fees, price: GasPrice, limit: bigint): Fees | undefined {
  const maxFeePerGas = larger(raised(previous.maxFeePerGas), price.baseFee + price.priorityFee);
  if (maxFeePerGas > limit) return undefined;
  const current = firstFees(price, limit);
  return {
    maxFeePerGas: larger(maxFeePerGas, current?.maxFeePerGas ?? 0n),
    maxPriorityFeePerGas: smaller(
      larger(raised(previous.maxPriorityFeePerGas), price.priorityFee),
      maxFeePerGas,
    ),
  };
}

/** Rounded up, so that a fee of a few wei grows too. */
const raised = (fee: bigint) => (fee * 12n) / 10n + 1n;
const larger = (a: bigint, b: bigint) => (a > b ? a : b);
const smaller = (a: bigint, b: bigint) => (a < b ? a : b);
