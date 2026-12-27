import { deployments } from "@youknow/shared";
import { expect, test, vi } from "vitest";
import { ok, refuse, type Result } from "#/contracts/public";
import type { PolicyScope, WalletProvider } from "#/contracts/service";
import {
  checkScope,
  confirmScope,
  createPolicyVerifier,
  type Pinned,
  pinMarkets,
  type PolicyQuestion,
  refusalOfSigning,
  type UnverifiedReason,
} from "#/wallet/policies";
import { buyer, market, profileKey } from "../support/fakes";
import {
  evidence,
  oldMarket,
  openingRule,
  paymentRule,
  pinned,
  policy,
  rejectRules,
  stranger,
} from "./examples";

const signal = new AbortController().signal;

/** Answers one read after another, and the last one again and again. */
function setUp(answers: Result<unknown>[], own: Pinned = pinned) {
  const onUnverified = vi.fn<(reason: UnverifiedReason) => void>();
  const readPolicies = vi.fn<WalletProvider["readPolicies"]>(
    async () => (answers.length > 1 ? answers.shift() : answers[0]) ?? refuse("internal"),
  );
  const verifier = createPolicyVerifier({ provider: { readPolicies }, pinned: own, onUnverified });
  return {
    verifier,
    readPolicies,
    onUnverified,
    resolve: () => verifier.resolve(profileKey, buyer, signal),
  };
}

async function resolved(answer: unknown, own?: Pinned): Promise<PolicyScope> {
  const result = await setUp([ok(answer)], own).resolve();
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

const pay: PolicyQuestion = {
  kind: "pay",
  address: buyer,
  chainId: 84_532,
  market,
  value: 50_000n,
};
const open: PolicyQuestion = { kind: "open", address: buyer, chainId: 84_532, market };

test("the scope names the profile, the address, the chain and the revision", async () => {
  expect(await resolved(evidence(policy()))).toEqual({
    profile: profileKey,
    address: buyer,
    chainId: 84_532,
    revision: expect.stringMatching(/^[0-9a-f]{64}$/),
    payments: { markets: [market], maxValue: 5_000_000n },
    openings: { markets: [market] },
  });
});

test("the revision depends on the content and not on the order of the keys", async () => {
  const { revision } = await resolved(evidence(policy()));
  const reversed = Object.fromEntries(Object.entries(policy()).toReversed()) as ReturnType<
    typeof policy
  >;
  expect((await resolved(evidence(reversed))).revision).toBe(revision);

  const changes = [
    resolved(evidence(policy(undefined, { updatedAt: "2026-12-26T13:00:00Z" }))),
    resolved(evidence(policy([openingRule, paymentRule, ...rejectRules]))),
    resolved(evidence(policy()), { ...pinned, payments: [market, oldMarket] }),
  ];
  for (const changed of await Promise.all(changes)) expect(changed.revision).not.toBe(revision);
});

test("insufficient evidence and a refusal have different codes", async () => {
  const missing = setUp([ok({})]);
  expect(await missing.resolve()).toEqual(refuse("policy_unverified"));
  expect(missing.onUnverified).toHaveBeenCalledExactlyOnceWith("unknown_format");

  const rejects = [paymentRule, openingRule].map((rule) => ({ ...rule, action: "reject" }));
  const denied = setUp([ok(evidence(policy([...rejects, ...rejectRules])))]);
  expect(await denied.resolve()).toEqual(refuse("policy_denied"));
});

test("a failed read refuses, and only reasons that the owner or a retry can fix are passed on", async () => {
  for (const code of ["market_unavailable", "internal", "not_found", "policy_denied"] as const)
    expect(await setUp([refuse(code)]).resolve()).toEqual(refuse("policy_unverified"));
  for (const code of ["wallet_locked", "provider_unavailable"] as const)
    expect(await setUp([refuse(code)]).resolve()).toEqual(refuse(code));
  expect(await setUp([refuse("rate_limited", 5)]).resolve()).toEqual(refuse("rate_limited", 5));
});

test("an answer after a cancellation is not used", async () => {
  const { verifier } = setUp([ok(evidence(policy()))]);
  expect(await verifier.resolve(profileKey, buyer, AbortSignal.abort())).toEqual(
    refuse("cancelled"),
  );
});

test("only an allowed payment or opening fits the scope", async () => {
  const scope = await resolved(evidence(policy()));
  expect(checkScope(scope, pay)).toEqual(ok(undefined));
  expect(checkScope(scope, { ...pay, value: 5_000_000n })).toEqual(ok(undefined));
  expect(checkScope(scope, open)).toEqual(ok(undefined));

  expect(checkScope(scope, { ...pay, value: 5_000_001n })).toEqual(refuse("policy_denied"));
  expect(checkScope(scope, { ...pay, value: 0n })).toEqual(refuse("policy_denied"));
  for (const question of [pay, open]) {
    expect(checkScope(scope, { ...question, market: stranger })).toEqual(refuse("policy_denied"));
    expect(checkScope(scope, { ...question, address: stranger })).toEqual(
      refuse("policy_unverified"),
    );
    expect(checkScope(scope, { ...question, chainId: 8453 })).toEqual(refuse("policy_unverified"));
  }
});

test("the rules are read again before a signature", async () => {
  const { verifier, readPolicies, resolve } = setUp([ok(evidence(policy()))]);
  const agreed = await resolve();
  if (!agreed.ok) throw new Error("not verified");
  expect(await confirmScope(verifier, agreed.value, pay, signal)).toEqual(agreed);
  expect(await confirmScope(verifier, agreed.value, open, signal)).toEqual(agreed);
  expect(readPolicies).toHaveBeenCalledTimes(3);
  expect(await confirmScope(verifier, agreed.value, { ...pay, market: stranger }, signal)).toEqual(
    refuse("policy_denied"),
  );
});

test.each<[string, Result<unknown>]>([
  ["were edited", ok(evidence(policy(undefined, { updatedAt: "2026-12-26T13:00:00Z" })))],
  ["were paused", ok(evidence(policy(undefined, { status: "paused" })))],
  ["were removed", ok(evidence())],
  ["cannot be read any more", refuse("internal")],
  ["belong to another address", ok({ ...evidence(policy()), account: { address: stranger } })],
])("a consent is void when the rules %s", async (_, later) => {
  const { verifier, resolve } = setUp([ok(evidence(policy())), later]);
  const agreed = await resolve();
  if (!agreed.ok) throw new Error("not verified");
  expect(await confirmScope(verifier, agreed.value, pay, signal)).toEqual(
    refuse("policy_unverified"),
  );
});

test("a refusal of Coinbase is known by its type alone", () => {
  expect(refusalOfSigning("policy_violation")).toBe("policy_denied");
  expect(refusalOfSigning("forbidden")).toBe("policy_unverified");
  expect(refusalOfSigning("unauthorized")).toBe("policy_unverified");
  for (const other of [
    "invalid_request",
    "authorization_expired",
    "the text policy_violation",
    undefined,
  ])
    expect(refusalOfSigning(other)).toBeUndefined();
});

test("payments go to the current market, openings to all of its chain", () => {
  const { current } = deployments;
  if (!current) throw new Error("no deployment");
  const old = { ...current, market: oldMarket };
  const elsewhere = { ...current, market: stranger, chainId: 8453 };
  expect(pinMarkets({ current, all: [old, current, elsewhere] })).toEqual({
    chainId: 84_532,
    usdc: current.usdc,
    payments: [current.market],
    openings: [oldMarket, current.market],
    maxValue: 5_000_000n,
  });
  expect(pinMarkets({ current: undefined, all: [] })).toBeUndefined();
  expect(pinMarkets({ current: elsewhere, all: [current, elsewhere] })).toBeUndefined();
});

test("the recommended rules fit the real deployment", async () => {
  const real = pinMarkets(deployments);
  if (!real) throw new Error("no deployment");
  const scope = await resolved(evidence(policy()), real);
  expect(scope.payments.markets).toEqual(real.payments);
  expect(scope.openings.markets).toEqual(real.openings);
});
