import { openForecastMessage } from "@youknow/shared";
import { expect, test } from "vitest";
import { judgePolicies, openingPattern } from "#/wallet/policies";
import { buyer, market, usdc } from "../support/fakes";
import {
  accountPolicy,
  evidence,
  type Json,
  limit,
  oldMarket,
  openingRule,
  payee,
  paymentRule,
  pinned,
  policy,
  rejectRules,
  stranger,
  typedDataRule,
} from "./examples";

const judge = (answer: unknown) => judgePolicies(answer, buyer, pinned);
const withRules = (...rules: unknown[]) => judge(evidence(policy(rules)));
const unverified = (reason: string) => ({ verdict: "unverified", reason });
const messageRule = (action: string, match: string) => ({
  action,
  operation: "signEvmMessage",
  criteria: [{ type: "evmMessage", match }],
});
const both = {
  verdict: "verified",
  payments: { markets: [market], maxValue: 5_000_000n },
  openings: { markets: [market] },
};
const onlyOpenings = { verdict: "verified", payments: { markets: [] }, openings: both.openings };
const onlyPayments = { verdict: "verified", payments: both.payments, openings: { markets: [] } };

test("the recommended rules allow a limited payment and an opening", () => {
  expect(judge(evidence(policy()))).toMatchObject(both);
});

test("the rules may be split between the project and the account", () => {
  const answer = evidence(policy(rejectRules), accountPolicy([paymentRule, openingRule]));
  expect(judge(answer)).toMatchObject(both);
});

test("rules of the account alone are enough when the project has none", () => {
  expect(judge(evidence(accountPolicy([paymentRule, openingRule, ...rejectRules])))).toMatchObject(
    both,
  );
});

test("the project and the account may both have an operation, and each accept counts", () => {
  const small = typedDataRule("accept", { conditions: [payee(market), limit("1000000")] });
  const answer = evidence(
    policy([small, openingRule, ...rejectRules]),
    accountPolicy([paymentRule]),
  );
  expect(judge(answer)).toMatchObject(both);
});

test("an account cannot take back what the project accepts", () => {
  const send = { action: "accept", operation: "sendEvmTransaction", criteria: [] };
  const answer = evidence(
    policy([send]),
    accountPolicy([paymentRule, openingRule, ...rejectRules]),
  );
  expect(judge(answer)).toEqual(unverified("forbidden_operation_accepted"));
});

test.each<[string, (answer: ReturnType<typeof evidence>) => unknown, string]>([
  ["not an object", () => "policies", "unknown_format"],
  [
    "a missing list of the project",
    ({ account, attached }) => ({ account, attached }),
    "unknown_format",
  ],
  [
    "another address",
    (answer) => ({ ...answer, account: { ...answer.account, address: stranger } }),
    "wrong_address",
  ],
  [
    "an account without the field",
    (answer) => ({ ...answer, account: { address: buyer }, attached: [] }),
    "attachment_unknown",
  ],
  [
    "a policy that could not be read",
    (answer) => ({ ...answer, attached: [] }),
    "attachment_mismatch",
  ],
  [
    "a policy that is not attached",
    (answer) => ({ ...answer, account: { ...answer.account, policies: [] } }),
    "attachment_mismatch",
  ],
  [
    "a project whose policy is not listed",
    (answer) => ({ ...answer, project: [] }),
    "attachment_mismatch",
  ],
  [
    "a policy that changed between two reads",
    (answer) => ({ ...answer, project: [policy(rejectRules)] }),
    "attachment_mismatch",
  ],
])("unusable evidence: %s", (_, change, reason) => {
  expect(judge(change(evidence(policy())))).toEqual(unverified(reason));
});

test("the ids of Coinbase have no version, and their case does not matter", () => {
  const id = "ABCDEF12-aaaa-0000-0000-abcdefabcdef";
  const answer = evidence(policy(undefined, { id }));
  answer.account.policies = [id.toLowerCase()];
  expect(judge(answer)).toMatchObject(both);
});

test("a second policy of the same scope is unknown to us", () => {
  const answer = evidence(accountPolicy(rejectRules), {
    ...accountPolicy([paymentRule, openingRule]),
    id: "33333333-3333-4333-8333-333333333333",
  });
  expect(judge(answer)).toEqual(unverified("attachment_mismatch"));
});

test.each([
  ["paused", { status: "paused", pausedAt: "2026-12-26T12:00:00Z" }],
  ["without a status", { status: undefined }],
])("a policy that is %s proves nothing", (_, more) => {
  expect(judge(evidence(policy(undefined, more)))).toEqual(unverified("not_active"));
  const answer = evidence(policy(), accountPolicy(rejectRules, more));
  expect(judge(answer)).toEqual(unverified("not_active"));
});

test("without any policy everything is allowed, so nothing is proven", () => {
  expect(judge(evidence())).toEqual(unverified("no_rules_for_operation"));
});

test.each([
  "signEvmHash",
  "signEvmTransaction",
  "sendEvmTransaction",
  "prepareUserOperation",
  "sendUserOperation",
])("%s needs a rule and may never be accepted", (operation) => {
  const others = rejectRules.filter((rule) => rule.operation !== operation);
  expect(withRules(paymentRule, openingRule, ...others)).toEqual(
    unverified("no_rules_for_operation"),
  );
  // Narrow, and next to a rule that rejects: still a way to use the key.
  const accept = {
    action: "accept",
    operation,
    criteria: [{ type: "ethValue", ethValue: "0", operator: "==" }],
  };
  expect(withRules(paymentRule, openingRule, ...rejectRules, accept)).toEqual(
    unverified("forbidden_operation_accepted"),
  );
});

test("a missing rule for payments or messages is no refusal", () => {
  expect(withRules(openingRule, ...rejectRules)).toEqual(unverified("no_rules_for_operation"));
  expect(withRules(paymentRule, ...rejectRules)).toEqual(unverified("no_rules_for_operation"));
});

test.each<[string, Json]>([
  ["an unknown operation", { action: "reject", operation: "signEvmEverything", criteria: [] }],
  ["an unknown action", { ...openingRule, action: "log" }],
  ["an unknown field of a rule", { ...openingRule, dryRun: true }],
  [
    "an unknown criterion in a rejecting rule",
    { action: "reject", operation: "signEvmTypedData", criteria: [{ type: "evmTypedDataAge" }] },
  ],
  [
    "an unknown operator",
    typedDataRule("accept", { conditions: [payee(market), limit("1", "!=")] }),
  ],
])("%s is not understood", (_, rule) => {
  expect(withRules(paymentRule, openingRule, ...rejectRules, rule)).toEqual(
    unverified("unknown_format"),
  );
});

test("an unknown field of a policy is not understood", () => {
  expect(judge(evidence(policy(undefined, { mode: "log" })))).toEqual(unverified("unknown_format"));
});

const [contract, field] = paymentRule.criteria as [Json, Json & { types: { types: Json } }];
const permit = { primaryType: "Permit", types: { Permit: [{ name: "value", type: "uint256" }] } };
const swapped = {
  primaryType: "TransferWithAuthorization",
  types: {
    TransferWithAuthorization: [
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
    ],
  },
};
const good = [payee(market), limit("5000000")];

test.each<[string, Json]>([
  ["another token", typedDataRule("accept", { addresses: [usdc, stranger] })],
  ["any token", { ...paymentRule, criteria: [field] }],
  [
    "every token but one",
    { ...paymentRule, criteria: [{ ...contract, operator: "not in" }, field] },
  ],
  ["any data of USDC", { ...paymentRule, criteria: [contract] }],
  ["another type", typedDataRule("accept", { types: permit })],
  ["another definition of the type", typedDataRule("accept", { types: swapped })],
  [
    "one more payee",
    typedDataRule("accept", { conditions: [payee(market, stranger), limit("1")] }),
  ],
  ["any payee", typedDataRule("accept", { conditions: [limit("1")] })],
  [
    "every payee but one",
    typedDataRule("accept", {
      conditions: [{ ...payee(stranger), operator: "not in" }, limit("1")],
    }),
  ],
  ["any amount", typedDataRule("accept", { conditions: [payee(market)] })],
  [
    "only a lower limit",
    typedDataRule("accept", { conditions: [payee(market), limit("1", ">=")] }),
  ],
  ["one unit too much", typedDataRule("accept", { conditions: [payee(market), limit("5000001")] })],
  ["two limits", typedDataRule("accept", { conditions: [...good, limit("1")] })],
  [
    "a condition that we cannot promise",
    typedDataRule("accept", {
      conditions: [...good, { path: "validBefore", operator: "<", value: "9" }],
    }),
  ],
])("payments are too broad: %s", (_, rule) => {
  // Next to the right rule, because one wide rule is enough.
  expect(withRules(rule, paymentRule, openingRule, ...rejectRules)).toEqual(
    unverified("payments_too_broad"),
  );
});

test("the limit of Coinbase counts, and `<` excludes its value", () => {
  const rule = typedDataRule("accept", { conditions: [payee(market), limit("1000000", "<")] });
  expect(withRules(rule, openingRule, ...rejectRules)).toMatchObject({
    payments: { markets: [market], maxValue: 999_999n },
  });
});

test("the domain may be part of the type", () => {
  const EIP712Domain = [
    { name: "name", type: "string" },
    { name: "version", type: "string" },
    { name: "chainId", type: "uint256" },
    { name: "verifyingContract", type: "address" },
  ];
  const types = { ...field.types, types: { ...field.types.types, EIP712Domain } };
  expect(withRules(typedDataRule("accept", { types }), openingRule, ...rejectRules)).toMatchObject(
    both,
  );
});

test("a rule for this buyer works, a rule for another one gives nothing", () => {
  const from = (address: string) =>
    typedDataRule("accept", {
      conditions: [...good, { path: "from", operator: "in", addresses: [address] }],
    });
  expect(withRules(from(buyer), openingRule, ...rejectRules)).toMatchObject(both);
  expect(withRules(from(stranger), openingRule, ...rejectRules)).toMatchObject(onlyOpenings);
});

test.each<[string, Json]>([
  ["everything of USDC", { ...paymentRule, action: "reject", criteria: [contract] }],
  ["the same payment", { ...paymentRule, action: "reject" }],
  ["a part of the amounts", typedDataRule("reject", { conditions: [limit("4999999", ">")] })],
  ["one amount", typedDataRule("reject", { conditions: [limit("50000", "==")] })],
  [
    "some deadlines",
    typedDataRule("reject", { conditions: [{ path: "validBefore", operator: ">", value: "9" }] }),
  ],
  ["another type, whose effect is unknown", typedDataRule("reject", { types: permit })],
])("a payment is refused when a rule rejects %s", (_, rule) => {
  expect(withRules(rule, paymentRule, openingRule, ...rejectRules)).toMatchObject(onlyOpenings);
  // Coinbase would let the project win. We do not rely on that.
  const answer = evidence(
    policy([paymentRule, openingRule, ...rejectRules]),
    accountPolicy([rule]),
  );
  expect(judge(answer)).toMatchObject(onlyOpenings);
});

test.each<[string, Json]>([
  [
    "other contracts",
    { ...paymentRule, action: "reject", criteria: [{ ...contract, operator: "not in" }] },
  ],
  [
    "other payees",
    typedDataRule("reject", { conditions: [{ ...payee(market), operator: "not in" }] }),
  ],
  ["larger amounts", typedDataRule("reject", { conditions: [limit("5000000", ">")] })],
  ["larger amounts, inclusive", typedDataRule("reject", { conditions: [limit("5000001", ">=")] })],
  ["the amount 0", typedDataRule("reject", { conditions: [limit("1", "<")] })],
])("a rule that rejects only %s does not matter", (_, rule) => {
  expect(withRules(rule, paymentRule, openingRule, ...rejectRules)).toMatchObject(both);
});

test("a retired market takes no payments, and its forecasts can be opened", () => {
  const rules = [
    typedDataRule("accept", { conditions: [payee(oldMarket), limit("5000000")] }),
    messageRule("accept", openingPattern({ chainId: 84_532, market: oldMarket })),
    ...rejectRules,
  ];
  expect(withRules(...rules)).toMatchObject({
    verdict: "verified",
    payments: { markets: [], maxValue: 0n },
    openings: { markets: [oldMarket] },
  });
});

const exact = openingPattern({ chainId: 84_532, market, buyer });

test.each([
  ["for every buyer", openingPattern({ chainId: 84_532, market })],
  ["for this buyer", exact],
  ["with escaped line breaks", exact.replaceAll("\n", "\\n")],
])("an opening rule %s", (_, match) => {
  expect(withRules(paymentRule, messageRule("accept", match), ...rejectRules)).toMatchObject(both);
});

test.each([
  ["only the first line", "^youknow open"],
  ["any text after the first line", "(?s)^youknow open\n.*$"],
  ["no beginning", exact.slice(1)],
  ["no end", exact.slice(0, -1)],
  ["an end of every line", `(?m)${exact}`],
  ["an alternative", `${exact}|.*`],
  ["another chain", exact.replace("84532", "8453")],
  ["an unknown market", openingPattern({ chainId: 84_532, market: stranger, buyer })],
  ["another buyer", openingPattern({ chainId: 84_532, market, buyer: stranger })],
])("openings are too broad: %s", (_, match) => {
  expect(withRules(paymentRule, openingRule, messageRule("accept", match), ...rejectRules)).toEqual(
    unverified("openings_too_broad"),
  );
});

test("any rule that rejects messages stops openings and leaves payments", () => {
  expect(
    withRules(paymentRule, openingRule, messageRule("reject", "^hello"), ...rejectRules),
  ).toMatchObject(onlyPayments);
});

test("rules that refuse both are a refusal, not missing evidence", () => {
  const rejectData = { ...paymentRule, action: "reject" };
  expect(withRules(rejectData, messageRule("reject", ".*"), ...rejectRules)).toEqual({
    verdict: "denied",
  });
});

test("the pattern fits the text that the market expects, and nothing next to it", () => {
  const text = openForecastMessage({
    chainId: 84_532,
    market,
    entryId: 7n,
    buyer,
    expiresAt: 1_800_000_300,
  });
  for (const pattern of [openingPattern({ chainId: 84_532, market }), exact]) {
    const matches = (changed: string) => new RegExp(pattern).test(changed);
    expect(matches(text)).toBe(true);
    for (const changed of [
      `${text}\nand more`,
      ` ${text}`,
      text.replace("youknow open", "youknow pay"),
      text.replace("84532", "8453"),
      text.replace(market, stranger),
      text.replace("entryId: 7", "entryId: 07"),
      text.replace("entryId: 7", "entryId: 7\nentryId: 8"),
      text.split("\n").slice(0, 5).join("\n"),
    ])
      expect(matches(changed)).toBe(false);
  }
  expect(openingPattern({ chainId: 84_532, market })).toBe(
    (openingRule.criteria as [{ match: string }])[0].match,
  );
});
