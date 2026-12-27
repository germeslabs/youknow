import { openingPattern } from "#/wallet/policies";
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
  policy,
  rejectRules,
  stranger,
  typedDataRule,
} from "./examples";

/** The decision table. `judge.test.ts` checks every line of it. */
export type PolicyCase = { name: string; evidence: unknown; expected: Json };

const both = {
  verdict: "verified",
  payments: { markets: [market], maxValue: 5_000_000n },
  openings: { markets: [market] },
};
const onlyOpenings = { ...both, payments: { markets: [], maxValue: 0n } };
const onlyPayments = { ...both, openings: { markets: [] } };
const unverified = (reason: string) => ({ verdict: "unverified", reason });

const messageRule = (action: string, match: string): Json => ({
  action,
  operation: "signEvmMessage",
  criteria: [{ type: "evmMessage", match }],
});
const send: Json = { action: "accept", operation: "sendEvmTransaction", criteria: [] };
const whole = () => evidence(policy());

const cases: PolicyCase[] = [];
const add = (name: string, answer: unknown, expected: Json) =>
  cases.push({ name, evidence: answer, expected });
const addRules = (name: string, rules: Json[], expected: Json) =>
  add(name, evidence(policy(rules)), expected);

add("the recommended rules", whole(), both);
add(
  "split between the project and the account",
  evidence(policy(rejectRules), accountPolicy([paymentRule, openingRule])),
  both,
);
add(
  "rules of the account alone",
  evidence(accountPolicy([paymentRule, openingRule, ...rejectRules])),
  both,
);
const small = typedDataRule("accept", { conditions: [payee(market), limit("1000000")] });
add(
  "an accept of the project and a larger one of the account",
  evidence(policy([small, openingRule, ...rejectRules]), accountPolicy([paymentRule])),
  both,
);
add(
  "an account cannot take back what the project accepts",
  evidence(policy([send]), accountPolicy([paymentRule, openingRule, ...rejectRules])),
  unverified("forbidden_operation_accepted"),
);

// Unusable evidence.
{
  const { account, project, attached } = whole();
  add("not an object", "policies", unverified("unknown_format"));
  add("a list instead of an object", [account, project, attached], unverified("unknown_format"));
  add("no list of the project", { account, attached }, unverified("unknown_format"));
  add("an extra part", { ...whole(), warnings: [] }, unverified("unknown_format"));
  add(
    "another address",
    { ...whole(), account: { ...account, address: stranger } },
    unverified("wrong_address"),
  );
  add(
    "the address in capitals",
    { ...whole(), account: { ...account, address: `0x${buyer.slice(2).toUpperCase()}` } },
    both,
  );
  add(
    "an account without the field",
    { project: [], attached: [], account: { address: buyer } },
    unverified("attachment_unknown"),
  );
  add(
    "null instead of the ids",
    { ...whole(), account: { ...account, policies: null } },
    unverified("unknown_format"),
  );
  add(
    "a policy that could not be read",
    { ...whole(), attached: [] },
    unverified("attachment_mismatch"),
  );
  add(
    "a policy that is not attached",
    { ...whole(), account: { ...account, policies: [] } },
    unverified("attachment_mismatch"),
  );
  add(
    "the same id twice",
    {
      project,
      attached: [...attached, ...attached],
      account: { ...account, policies: [...(account.policies ?? []), ...(account.policies ?? [])] },
    },
    unverified("attachment_mismatch"),
  );
  add(
    "a project whose policy is not listed",
    { ...whole(), project: [] },
    unverified("attachment_mismatch"),
  );
  add(
    "a policy that changed between two reads",
    { ...whole(), project: [policy(rejectRules)] },
    unverified("attachment_mismatch"),
  );
  const odd = "ABCDEF12-aaaa-0000-0000-abcdefabcdef";
  const oddAnswer = evidence(policy(undefined, { id: odd }));
  oddAnswer.account.policies = [odd.toLowerCase()];
  add("an id without a version and in another case", oddAnswer, both);
}
add(
  "two policies of the same scope",
  evidence(accountPolicy(rejectRules), {
    ...accountPolicy([paymentRule, openingRule]),
    id: "33333333-3333-4333-8333-333333333333",
  }),
  unverified("attachment_mismatch"),
);
const paused = { status: "paused", pausedAt: "2026-12-26T12:00:00Z" };
add("a paused policy", evidence(policy(undefined, paused)), unverified("not_active"));
add(
  "a paused policy of the account",
  evidence(policy(), accountPolicy(rejectRules, paused)),
  unverified("not_active"),
);
const { status: _, ...noStatus } = policy();
add(
  "a policy without a status",
  evidence(noStatus as typeof noStatus & { id: string; rules: Json[] }),
  unverified("not_active"),
);
add("no policy at all", evidence(), unverified("no_rules_for_operation"));
add(
  "an unknown field of a policy",
  evidence(policy(undefined, { mode: "log" })),
  unverified("unknown_format"),
);
add(
  "an unknown status",
  evidence(policy(undefined, { status: "draft" })),
  unverified("unknown_format"),
);

// Operations that a buyer never needs.
for (const rule of rejectRules) {
  const operation = String(rule.operation);
  const others = rejectRules.filter((other) => other !== rule);
  addRules(
    `no rule for ${operation}`,
    [paymentRule, openingRule, ...others],
    unverified("no_rules_for_operation"),
  );
  // Narrow, and next to a rule that rejects: still a way to use the key.
  const criteria = [{ type: "ethValue", ethValue: "0", operator: "==" }];
  addRules(
    `an accepting rule for ${operation}`,
    [paymentRule, openingRule, ...rejectRules, { action: "accept", operation, criteria }],
    unverified("forbidden_operation_accepted"),
  );
}
addRules(
  "no rule for payments",
  [openingRule, ...rejectRules],
  unverified("no_rules_for_operation"),
);
addRules(
  "no rule for messages",
  [paymentRule, ...rejectRules],
  unverified("no_rules_for_operation"),
);
addRules(
  "rules for Solana do not matter",
  [paymentRule, openingRule, ...rejectRules, { ...send, operation: "sendSolTransaction" }],
  both,
);

const typedDataWith = (...criteria: unknown[]): Json => ({ ...paymentRule, criteria });
const unknownRules: [string, Json][] = [
  ["an unknown operation", { action: "reject", operation: "signEvmEverything", criteria: [] }],
  ["an unknown action", { ...openingRule, action: "log" }],
  ["an unknown field of a rule", { ...openingRule, dryRun: true }],
  ["an unknown field of a payment rule", { ...paymentRule, dryRun: true }],
  ["an unknown field of a forbidden rule", { ...rejectRules[0], dryRun: true }],
  ["an unknown criterion", { ...typedDataWith({ type: "evmTypedDataAge" }), action: "reject" }],
  ["a rule without criteria", typedDataWith()],
  [
    "an unknown operator",
    typedDataRule("accept", { conditions: [payee(market), limit("1", "!=")] }),
  ],
  ["a limit below zero", typedDataRule("accept", { conditions: [payee(market), limit("-1")] })],
  [
    "a limit that is a number",
    typedDataRule("accept", { conditions: [payee(market), { ...limit("1"), value: 1 }] }),
  ],
  [
    "a payee that is no address",
    typedDataRule("accept", { conditions: [payee("0x12"), limit("1")] }),
  ],
  ["an empty list of payees", typedDataRule("accept", { conditions: [payee(), limit("1")] })],
];
for (const [name, rule] of unknownRules)
  addRules(name, [paymentRule, openingRule, ...rejectRules, rule], unverified("unknown_format"));

// Accepting rules for payments. Next to the right one, because one wide rule is enough.
const [contract, field] = paymentRule.criteria as [Json, Json & { types: { types: Json } }];
const permit = { primaryType: "Permit", types: { Permit: [{ name: "value", type: "uint256" }] } };
const definition = (...fields: [string, string][]) => ({
  primaryType: "TransferWithAuthorization",
  types: { TransferWithAuthorization: fields.map(([name, type]) => ({ name, type })) },
});
// As `JSON.parse` makes it: a key of its own, not a change of the prototype.
const hidden: unknown = JSON.parse(
  JSON.stringify(field.types).replace('"types":{', '"types":{"__proto__":[],'),
);
addRules(
  "a type with the name of the prototype",
  [typedDataRule("accept", { types: hidden }), openingRule, ...rejectRules],
  unverified("unknown_format"),
);
const good = [payee(market), limit("5000000")];
const other = (condition: Json) => typedDataRule("accept", { conditions: [...good, condition] });
const wideRules: [string, Json][] = [
  ["another token", typedDataRule("accept", { addresses: [usdc, stranger] })],
  ["any token", typedDataWith(field)],
  ["every token but one", typedDataWith({ ...contract, operator: "not in" }, field)],
  ["two criteria for the token", typedDataWith(contract, contract, field)],
  ["any data of USDC", typedDataWith(contract)],
  ["two criteria for the fields", typedDataWith(contract, field, field)],
  ["another type", typedDataRule("accept", { types: permit })],
  [
    "another definition of the type",
    typedDataRule("accept", { types: definition(["to", "address"], ["value", "uint256"]) }),
  ],
  [
    "a field of another type",
    typedDataRule("accept", {
      types: definition(
        ["from", "address"],
        ["to", "address"],
        ["value", "uint128"],
        ["validAfter", "uint256"],
        ["validBefore", "uint256"],
        ["nonce", "bytes32"],
      ),
    }),
  ],
  [
    "another definition of the domain",
    typedDataRule("accept", {
      types: {
        ...field.types,
        types: { ...field.types.types, EIP712Domain: [{ name: "name", type: "string" }] },
      },
    }),
  ],
  [
    "one more type",
    typedDataRule("accept", {
      types: { ...field.types, types: { ...field.types.types, ...permit.types } },
    }),
  ],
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
  [
    "more than 128 bits",
    typedDataRule("accept", { conditions: [payee(market), limit(String(2n ** 128n + 1n))] }),
  ],
  ["two limits", other(limit("1"))],
  ["a deadline that we cannot promise", other({ path: "validBefore", operator: "<", value: "9" })],
  ["a condition on a text", other({ path: "nonce", match: "^0x" })],
  ["every buyer but one", other({ path: "from", operator: "not in", addresses: [stranger] })],
];
for (const [name, rule] of wideRules)
  addRules(
    `payments are too broad: ${name}`,
    [rule, paymentRule, openingRule, ...rejectRules],
    unverified("payments_too_broad"),
  );

const alone = (rule: Json) => [rule, openingRule, ...rejectRules];
addRules(
  "`<` excludes its value",
  alone(typedDataRule("accept", { conditions: [payee(market), limit("1000000", "<")] })),
  { ...both, payments: { markets: [market], maxValue: 999_999n } },
);
addRules(
  "a limit of nothing",
  alone(typedDataRule("accept", { conditions: [payee(market), limit("0", "<")] })),
  onlyOpenings,
);
addRules(
  "the domain as a part of the type",
  alone(
    typedDataRule("accept", {
      types: {
        ...field.types,
        types: {
          ...field.types.types,
          EIP712Domain: [
            { name: "name", type: "string" },
            { name: "version", type: "string" },
            { name: "chainId", type: "uint256" },
            { name: "verifyingContract", type: "address" },
          ],
        },
      },
    }),
  ),
  both,
);
addRules(
  "a payment rule for this buyer",
  alone(other({ path: "from", operator: "in", addresses: [buyer] })),
  both,
);
addRules(
  "a payment rule for another buyer",
  alone(other({ path: "from", operator: "in", addresses: [stranger] })),
  onlyOpenings,
);

// Rejecting rules for payments.
const reject = (...conditions: unknown[]) => typedDataRule("reject", { conditions });
const overlapping: [string, Json][] = [
  ["everything of USDC", { ...typedDataWith(contract), action: "reject" }],
  ["the same payment", { ...paymentRule, action: "reject" }],
  ["a part of the amounts", reject(limit("4999999", ">"))],
  ["the largest amount", reject(limit("5000000", ">="))],
  ["the smallest amount", reject(limit("1", "<="))],
  ["one amount", reject(limit("50000", "=="))],
  ["some deadlines", reject({ path: "validBefore", operator: ">", value: "9" })],
  ["some texts", reject({ path: "nonce", match: "^hello" })],
  ["another type, whose effect is unknown", typedDataRule("reject", { types: permit })],
];
for (const [name, rule] of overlapping) {
  addRules(`a rule rejects ${name}`, [rule, ...alone(paymentRule)], onlyOpenings);
  // Coinbase would let the project win. We do not rely on that.
  add(
    `the account rejects ${name}`,
    evidence(policy(alone(paymentRule)), accountPolicy([rule])),
    onlyOpenings,
  );
}
const harmless: [string, Json][] = [
  ["other contracts", { ...typedDataWith({ ...contract, operator: "not in" }), action: "reject" }],
  ["other payees", reject({ ...payee(market), operator: "not in" })],
  ["one other payee", reject(payee(stranger))],
  ["other buyers", reject({ path: "from", operator: "not in", addresses: [buyer] })],
  ["larger amounts", reject(limit("5000000", ">"))],
  ["larger amounts, inclusive", reject(limit("5000001", ">="))],
  ["one larger amount", reject(limit(String(2n ** 200n), "=="))],
  ["the amount 0", reject(limit("1", "<"))],
  ["the amount 0, inclusive", reject(limit("0", "<="))],
];
for (const [name, rule] of harmless)
  addRules(`a rule rejects only ${name}`, [rule, ...alone(paymentRule)], both);

// Openings.
const pattern = (of: `0x${string}`, by?: `0x${string}`) =>
  openingPattern({ chainId: 84_532, market: of, ...(by && { buyer: by }) });
const exact = pattern(market, buyer);
addRules(
  "a retired market takes no payments, and its forecasts can be opened",
  [
    typedDataRule("accept", { conditions: [payee(oldMarket), limit("5000000")] }),
    messageRule("accept", pattern(oldMarket)),
    ...rejectRules,
  ],
  { ...onlyOpenings, openings: { markets: [oldMarket] } },
);
addRules(
  "openings of both markets",
  [paymentRule, messageRule("accept", pattern(oldMarket)), openingRule, ...rejectRules],
  { ...both, openings: { markets: [market, oldMarket] } },
);
const narrow: [string, string][] = [
  ["for this buyer", exact],
  ["with escaped line breaks", exact.replaceAll("\n", "\\n")],
];
for (const [name, match] of narrow)
  addRules(
    `an opening rule ${name}`,
    [paymentRule, messageRule("accept", match), ...rejectRules],
    both,
  );
const wide: [string, string][] = [
  ["only the first line", "^youknow open"],
  ["any text after the first line", "(?s)^youknow open\n.*$"],
  ["no beginning", exact.slice(1)],
  ["no end", exact.slice(0, -1)],
  ["an end of every line", `(?m)${exact}`],
  ["an alternative", `${exact}|.*`],
  ["another chain", exact.replace("84532", "8453")],
  ["an unknown market", pattern(stranger, buyer)],
  ["another buyer", pattern(market, stranger)],
];
for (const [name, match] of wide)
  addRules(
    `openings are too broad: ${name}`,
    [paymentRule, openingRule, messageRule("accept", match), ...rejectRules],
    unverified("openings_too_broad"),
  );
addRules(
  "openings are too broad: two criteria",
  [
    paymentRule,
    {
      ...openingRule,
      criteria: [...(openingRule.criteria as Json[]), { type: "evmMessage", match: "." }],
    },
    ...rejectRules,
  ],
  unverified("openings_too_broad"),
);
addRules(
  "a rule rejects some messages",
  [paymentRule, openingRule, messageRule("reject", "^hello"), ...rejectRules],
  onlyPayments,
);
addRules(
  "rules that refuse both",
  [{ ...paymentRule, action: "reject" }, messageRule("reject", ".*"), ...rejectRules],
  { verdict: "denied" },
);

export const policyCases: readonly PolicyCase[] = cases;
