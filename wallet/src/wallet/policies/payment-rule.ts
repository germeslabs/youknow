import type { Condition, FieldCriterion, TypedDataRule } from "./evidence";

type Hex = `0x${string}`;

const PAYMENT = "TransferWithAuthorization";

const paymentFields = [
  ["from", "address"],
  ["to", "address"],
  ["value", "uint256"],
  ["validAfter", "uint256"],
  ["validBefore", "uint256"],
  ["nonce", "bytes32"],
];
const domainFields = [
  ["name", "string"],
  ["version", "string"],
  ["chainId", "uint256"],
  ["verifyingContract", "address"],
];

export type Payments = { usdc: Hex; buyer: Hex };
type Allowance = { markets: readonly string[]; maxValue: bigint };

/**
 * What an accepting rule lets this buyer pay. `undefined` when it is wider than a limited USDC transfer to named payees,
 * or has a condition that we cannot promise to a later purchase.
 */
export function readAllowance(
  { criteria }: TypedDataRule,
  { usdc, buyer }: Payments,
): Allowance | undefined {
  const [contract, ...moreContracts] = criteria.filter(
    (item) => item.type === "evmTypedDataVerifyingContract",
  );
  const [field, ...moreFields] = criteria.filter((item) => item.type === "evmTypedDataField");
  if (!contract || !field || moreContracts.length || moreFields.length) return undefined;
  if (contract.operator !== "in" || contract.addresses.some((address) => address !== usdc))
    return undefined;
  if (!isPayment(field)) return undefined;

  let markets: readonly string[] | undefined;
  let maxValue: bigint | undefined;
  let isForBuyer = true;
  const seen = new Set<string>();
  for (const condition of field.conditions) {
    if (seen.has(condition.path)) return undefined;
    seen.add(condition.path);
    if (condition.path === "to" && "addresses" in condition && condition.operator === "in")
      markets = condition.addresses;
    else if (condition.path === "from" && "addresses" in condition && condition.operator === "in")
      isForBuyer = condition.addresses.includes(buyer);
    else if (condition.path === "value" && "value" in condition && condition.operator === "<=")
      maxValue = condition.value;
    else if (condition.path === "value" && "value" in condition && condition.operator === "<")
      maxValue = condition.value - 1n;
    else return undefined;
  }
  if (!markets || maxValue === undefined) return undefined;
  // A payment from another address moves nothing of this buyer, so such a rule gives nothing.
  return { markets: isForBuyer ? markets : [], maxValue };
}

/**
 * Whether a rejecting rule may match some payment of 1 to `maxValue` to this market. It is harmless only when one of its
 * criteria can never be met.
 */
export function mayReject(
  { criteria }: TypedDataRule,
  payment: Payments & { market: Hex; maxValue: bigint },
): boolean {
  return !criteria.some((criterion) =>
    criterion.type === "evmTypedDataVerifyingContract"
      ? isExcluded(criterion, payment.usdc)
      : // Coinbase does not say what a criterion for another type does with ours, so it may match.
        isPayment(criterion) && criterion.conditions.some((item) => neverHolds(item, payment)),
  );
}

function neverHolds(
  condition: Condition,
  { buyer, market, maxValue }: Payments & { market: Hex; maxValue: bigint },
): boolean {
  if ("addresses" in condition) {
    if (condition.path === "to") return isExcluded(condition, market);
    if (condition.path === "from") return isExcluded(condition, buyer);
    return false;
  }
  if (!("value" in condition) || condition.path !== "value") return false;
  const { operator, value } = condition;
  switch (operator) {
    case ">":
      return maxValue <= value;
    case ">=":
      return maxValue < value;
    case "<":
      return value <= 1n;
    case "<=":
      return value < 1n;
    case "==":
      return value < 1n || value > maxValue;
  }
}

const isExcluded = (
  { operator, addresses }: { operator: "in" | "not in"; addresses: readonly string[] },
  address: string,
) => addresses.includes(address) !== (operator === "in");

/** The type has to be the one that USDC hashes. Another definition under the same name is another message. */
function isPayment({ types: { primaryType, types } }: FieldCriterion): boolean {
  const { [PAYMENT]: payment, EIP712Domain: domain, ...others } = types;
  return (
    primaryType === PAYMENT &&
    Object.keys(others).length === 0 &&
    hasFields(payment, paymentFields) &&
    (domain === undefined || hasFields(domain, domainFields))
  );
}

const hasFields = (
  found: readonly { name: string; type: string }[] | undefined,
  expected: readonly (readonly string[])[],
) =>
  found?.length === expected.length &&
  found.every(({ name, type }, at) => name === expected[at]?.[0] && type === expected[at]?.[1]);
