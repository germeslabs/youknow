import { expect, test } from "vitest";
import { createPolicyVerifier } from "#/wallet/policies";
import { signal, stubReader } from "../provider/stub";
import { buyer, market, profileKey } from "../support/fakes";
import { accountId, accountPolicy, evidence, pinned, policy, projectId } from "./examples";

/** The real client of Coinbase and the check together, over answers in the form of its CLI. */
function resolve(change: { project?: object; attached?: object } = {}) {
  const own = policy();
  const second = accountPolicy(own.rules);
  const { reader } = stubReader({
    accounts: [[evidence(own, second).account]],
    projectPolicies: [[change.project ?? own]],
    accountPolicies: { [projectId]: change.project ?? own, [accountId]: change.attached ?? second },
  });
  return createPolicyVerifier({ provider: reader, pinned }).resolve(profileKey, buyer, signal);
}

/** As `JSON.parse` makes it: a field of its own, not a change of the prototype. */
const withHiddenField = (value: object): object =>
  JSON.parse(JSON.stringify(value).replace("{", '{"__proto__":{"paused":true},'));

test("what the client reads is enough for the check", async () => {
  expect(await resolve()).toMatchObject({
    ok: true,
    value: { address: buyer, payments: { markets: [market] } },
  });
});

test.each([
  ["the project policy", { project: withHiddenField(policy()) }],
  ["the account policy", { attached: withHiddenField(accountPolicy(policy().rules)) }],
])("the client does not lose an unknown field of %s", async (_, change) => {
  expect(await resolve(change)).toEqual({ ok: false, error: { code: "policy_unverified" } });
});
