import type { Pinned } from "#/wallet/policies";
import { buyer, market, usdc } from "../support/fakes";
import recommended from "./buyer-policy.json" with { type: "json" };

/** Built from the schemas of Coinbase. NOT recorded from a real project: that check is still open, see the specification. */

export const oldMarket = `0x${"0d".repeat(20)}` as const;
export const stranger = `0x${"66".repeat(20)}` as const;

export const pinned: Pinned = {
  chainId: 84_532,
  usdc,
  payments: [market],
  openings: [market, oldMarket],
  maxValue: 5_000_000n,
};

export type Json = Record<string, unknown>;
export type Policy = Json & { id: string; rules: Json[] };

export const projectId = "11111111-1111-4111-8111-111111111111";
export const accountId = "22222222-2222-4222-8222-222222222222";

export const policy = (rules: unknown[] = recommended.rules, more: Json = {}): Policy => ({
  id: projectId,
  description: recommended.description,
  scope: "project",
  status: "active",
  createdAt: "2026-12-26T12:00:00Z",
  updatedAt: "2026-12-26T12:00:00Z",
  ...more,
  rules: structuredClone(rules) as Json[],
});
export const accountPolicy = (rules: unknown[], more: Json = {}): Policy =>
  policy(rules, { id: accountId, scope: "account", ...more });

export function evidence(...policies: Policy[]) {
  return {
    account: {
      address: buyer as string,
      name: "youknow-buyer",
      policies: policies.map(({ id }) => id) as string[] | undefined,
      createdAt: "2026-12-26T12:00:00Z",
    },
    project: policies.filter(({ scope }) => scope === "project"),
    attached: policies,
  };
}

const { rules } = recommended;
const pick = (action: string, operation: string) =>
  rules.find((rule) => rule.action === action && rule.operation === operation) as Json;

export const paymentRule = pick("accept", "signEvmTypedData");
export const openingRule = pick("accept", "signEvmMessage");
/** Everything except the two accepting rules. */
export const rejectRules = rules.filter(({ action }) => action === "reject") as Json[];

type FieldChange = { types?: unknown; conditions?: unknown[]; addresses?: string[] };
/** The accepting rule for payments with other parts, or a rejecting one. */
export function typedDataRule(action: "accept" | "reject", change: FieldChange): Json {
  const [contract, field] = paymentRule.criteria as [Json, Json];
  return {
    action,
    operation: "signEvmTypedData",
    criteria: [
      { ...contract, ...(change.addresses && { addresses: change.addresses }) },
      {
        ...field,
        ...(change.types !== undefined && { types: change.types }),
        ...(change.conditions && { conditions: change.conditions }),
      },
    ],
  };
}

export const payee = (...addresses: string[]) => ({ path: "to", operator: "in", addresses });
export const limit = (value: string, operator = "<=") => ({ path: "value", operator, value });
