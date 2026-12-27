import { z } from "zod";
import { addressSchema } from "#/contracts/public";

/**
 * What Coinbase returns about an account and its rules, after the schemas of `@coinbase/cdp-cli` 2.0.182. The objects of a
 * policy are strict: a field that we do not know could change what a rule means, so it makes the evidence unusable.
 */

/** Coinbase asks only for the form, not for a version of RFC 9562. */
const idSchema = z.guid().toLowerCase();
const actionSchema = z.enum(["accept", "reject"]);
const wholeNumberSchema = z.string().regex(/^\d{1,78}$/);
const listOperatorSchema = z.enum(["in", "not in"]);
const addressListSchema = z.array(addressSchema.toLowerCase()).min(1).max(300);

const addressCondition = z.strictObject({
  path: z.string(),
  operator: listOperatorSchema,
  addresses: addressListSchema,
});
const numberCondition = z.strictObject({
  path: z.string(),
  operator: z.enum(["<", "<=", ">", ">=", "=="]),
  value: wholeNumberSchema.transform(BigInt),
});
const textCondition = z.strictObject({ path: z.string(), match: z.string() });
const conditionSchema = z.union([addressCondition, numberCondition, textCondition]);
export type Condition = z.infer<typeof conditionSchema>;

const contractCriterion = z.strictObject({
  type: z.literal("evmTypedDataVerifyingContract"),
  operator: listOperatorSchema,
  addresses: addressListSchema,
});
const typesSchema = z.record(
  z.string(),
  z.array(z.strictObject({ name: z.string(), type: z.string() })),
);

const fieldCriterion = z.strictObject({
  type: z.literal("evmTypedDataField"),
  types: z.strictObject({
    primaryType: z.string(),
    // A record drops a key with this name without an error, so the type would escape the check.
    types: z
      .unknown()
      .refine((types) => !(types instanceof Object && Object.hasOwn(types, "__proto__")))
      .pipe(typesSchema),
  }),
  conditions: z.array(conditionSchema),
});
export type FieldCriterion = z.infer<typeof fieldCriterion>;

const typedDataRule = z.strictObject({
  action: actionSchema,
  operation: z.literal("signEvmTypedData"),
  criteria: z.array(z.discriminatedUnion("type", [contractCriterion, fieldCriterion])).min(1),
});
export type TypedDataRule = z.infer<typeof typedDataRule>;

const messageRule = z.strictObject({
  action: actionSchema,
  operation: z.literal("signEvmMessage"),
  criteria: z.array(z.strictObject({ type: z.literal("evmMessage"), match: z.string() })).min(1),
});
export type MessageRule = z.infer<typeof messageRule>;

/** Each of these could move money or sign anything with the key of the buyer, so no active rule may accept one. */
export const forbiddenOperations = [
  "signEvmHash",
  "signEvmTransaction",
  "sendEvmTransaction",
  "prepareUserOperation",
  "sendUserOperation",
] as const;

const forbiddenRule = z.strictObject({
  action: actionSchema,
  operation: z.enum(forbiddenOperations),
  /** Not needed: a rule that accepts any part of it is already too much. */
  criteria: z.unknown().optional(),
});

/** Operations of Solana accounts, of end users and of custodial transfers. They cannot use the key of an EVM account. */
const unrelatedRule = z.strictObject({
  action: actionSchema,
  operation: z.enum([
    "signSolTransaction",
    "sendSolTransaction",
    "signSolMessage",
    "signEndUserEvmTransaction",
    "sendEndUserEvmTransaction",
    "signEndUserEvmMessage",
    "signEndUserEvmTypedData",
    "signEndUserEvmHash",
    "signEndUserSolTransaction",
    "sendEndUserSolTransaction",
    "signEndUserSolMessage",
    "sendEndUserEvmAsset",
    "sendEndUserSolAsset",
    "sendEndUserOperation",
    "createEndUserEvmSwap",
    "transfer",
  ]),
  criteria: z.unknown().optional(),
});

const ruleSchema = z.discriminatedUnion("operation", [
  typedDataRule,
  messageRule,
  forbiddenRule,
  unrelatedRule,
]);
export type Rule = z.infer<typeof ruleSchema>;

const policySchema = z.strictObject({
  id: idSchema,
  description: z.string().optional(),
  scope: z.enum(["project", "account"]),
  /** Optional in the schema of Coinbase. Without it nothing shows that the rules are in force. */
  status: z.enum(["active", "paused"]).optional(),
  pausedAt: z.string().optional(),
  resumeAt: z.string().optional(),
  rules: z.array(ruleSchema).max(100),
  createdAt: z.string(),
  updatedAt: z.string().min(1),
});
export type Policy = z.infer<typeof policySchema>;

/** The answer of `WalletProvider.readPolicies`: the objects of the API as they are, without the envelope of MCP. */
export const evidenceSchema = z.strictObject({
  /** `cdp_evm_accounts_get`. Its other fields say nothing about rules. */
  account: z.object({
    address: addressSchema.toLowerCase(),
    /** Both the policy of the project and the one of the account, by the description of Coinbase. */
    policies: z.array(idSchema).optional(),
  }),
  /** Every page of `cdp_policy_engine_policies_list` with the scope `project`. */
  project: z.array(policySchema),
  /** `cdp_policy_engine_policies_get` for every id in `account.policies`. */
  attached: z.array(policySchema),
});
export type Evidence = z.infer<typeof evidenceSchema>;
