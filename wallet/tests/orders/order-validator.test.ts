import { deployments } from "@youknow/shared";
import { hashTypedData } from "viem";
import { expect, it } from "vitest";
import { inspectOrder, type ListedQuestion, orderValidator } from "#/security/order-validator";
import { hashOrder, toTypedData } from "#/security/typed-data";
import { quote, policyScope, profile, snapshot } from "../support/fakes";
import { questionOf, vectors } from "./vectors";

function accept(question: ListedQuestion) {
  const result = orderValidator.check(question);
  if (!result.ok) throw new Error(`Refused with ${result.error.code}`);
  return result.value;
}

it.each(vectors.accepted)("accepts $name", (vector) => {
  const order = accept(questionOf(vector));
  expect(order.deadlines).toEqual({
    submitBefore: BigInt(vector.submitBefore),
    validBefore: BigInt(vector.validBefore),
  });
  expect(hashOrder(order)).toBe(vector.digest);
  expect(hashTypedData(toTypedData(order) as Parameters<typeof hashTypedData>[0])).toBe(
    vector.digest,
  );
});

it.each(vectors.refused)("refuses $name", (vector) => {
  const question = questionOf(vector);
  expect(inspectOrder(question)).toEqual({ refusal: { code: vector.code, field: vector.field } });
  expect(orderValidator.check(question)).toEqual({ ok: false, error: { code: vector.code } });
});

it.each(vectors.recheck)("checks again before signing: $name", (vector) => {
  const again = orderValidator.check(questionOf(vector));
  const result = again.ok
    ? orderValidator.isSameOrder(accept(questionOf()), again.value)
      ? "same"
      : "different"
    : again.error.code;
  expect(result).toBe(vector.result);
});

it("signs exactly what the market sent, and nothing else of it", () => {
  const question = questionOf();
  const { orderId, entry, usdc, authorization } = accept(question);
  expect({ orderId, entry, usdc, authorization }).toEqual({
    orderId: "order-1",
    entry: question.request.entry,
    usdc: "0x036cbd53842c5426634e7929541ec2318f3dcf7e",
    authorization: {
      from: question.profile.address,
      to: question.request.entry.market,
      value: 50_000n,
      validAfter: 0n,
      validBefore: 1_800_000_095n,
      nonce: `0x${"a1".repeat(32)}`,
    },
  });
});

it("cannot be changed after the check, also through the quote", () => {
  const question = questionOf();
  const order = accept(question);
  const digest = hashOrder(order);
  const { message } = question.quote.typedData as { message: Record<string, string> };
  message.value = "1000000";
  expect(hashOrder(order)).toBe(digest);
  for (const part of [order, order.entry, order.authorization, order.deadlines])
    expect(Object.isFrozen(part)).toBe(true);
});

it("knows the token of the specification", () => {
  expect(deployments.all.filter(({ chainId }) => chainId === 84_532)).not.toHaveLength(0);
  for (const { usdc } of deployments.all)
    expect(usdc).toBe("0x036CbD53842c5426634e7929541eC2318f3dCF7e".toLowerCase());
});

it("accepts the shared fakes, so that other tickets can use the real check", () => {
  const request = { entry: questionOf().request.entry, maxPrice: 50_000n };
  const { listing } = questionOf();
  const question = { request, profile, listing, quote, policy: policyScope, chain: snapshot };
  expect(orderValidator.check(question).ok).toBe(true);
});

it("refuses when nobody asked the market whether it has the forecast", () => {
  const { listing: _, ...question } = questionOf();
  expect(orderValidator.check(question)).toEqual({ ok: false, error: { code: "not_for_sale" } });
});
