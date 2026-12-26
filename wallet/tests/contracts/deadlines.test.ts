import { describe, expect, it } from "vitest";
import { parseReference } from "#/contracts/public";
import { canStillCharge, canSubmit, latestValidBefore, submitBefore } from "#/contracts/service";
import {
  buyer,
  entry,
  fakeChainReader,
  fakeClock,
  fakeOperationStore,
  profileKey,
  seller,
  snapshot,
} from "../support/fakes";
import vectors from "../vectors/deadlines.json" with { type: "json" };

it.each(vectors)("two deadlines: $name", (vector) => {
  const start = BigInt(vector.start);
  const validBefore = latestValidBefore(BigInt(vector.now), start);
  expect(validBefore).toBe(BigInt(vector.validBefore));
  expect(submitBefore(start, validBefore)).toBe(BigInt(vector.submitBefore));
});

describe("a purchase 100 seconds before the start", () => {
  const begin = 1_800_000_000n;
  const start = begin + 100n;
  const validBefore = latestValidBefore(begin, start);
  const limits = { validBefore, submitBefore: submitBefore(start, validBefore) };

  it("may be submitted for 70 seconds and charged for 95", () => {
    const clock = fakeClock(begin);
    clock.advance(70n);
    expect(canSubmit(clock.now(), limits)).toBe(true);
    clock.advance(1n);
    expect(canSubmit(clock.now(), limits)).toBe(false);
    clock.advance(23n);
    expect(canStillCharge(clock.now(), limits)).toBe(true);
    clock.advance(1n);
    expect(canStillCharge(clock.now(), limits)).toBe(false);
  });

  it("is refused at second 80, while an earlier payment keeps its reservation", async () => {
    const store = fakeOperationStore();
    const request = { profile: profileKey, entry: parseReference(entry), buyer };
    const reserved = await store.reserve(request);
    if (!reserved.ok) throw new Error(reserved.error.code);
    const { operationId } = reserved.value.operation;
    const payment = {
      orderId: "order-1",
      nonce: `0x${"a1".repeat(32)}`,
      value: 50_000n,
      seller,
      commitHash: snapshot.entry.commitHash,
      deadlines: limits,
    } as const;
    await store.recordChecked(operationId, payment);
    await store.advance(operationId, "checked", "awaiting_consent");
    await store.advance(operationId, "awaiting_consent", "submitted");
    await store.recover();

    const clock = fakeClock(begin);
    clock.advance(80n);
    expect(canSubmit(clock.now(), limits)).toBe(false);
    expect(canStillCharge(clock.now(), limits)).toBe(true);
    expect(await store.reserve(request)).toMatchObject({
      ok: true,
      value: { isNew: false, operation: { operationId, state: "pending_verification" } },
    });
    const otherProfile = { ...profileKey, profileId: "other" };
    expect(await store.reserve({ ...request, profile: otherProfile })).toMatchObject({
      error: { code: "operation_in_progress" },
    });
    expect(await store.read(operationId, otherProfile)).toMatchObject({
      error: { code: "not_found" },
    });

    const question = { entry: request.entry, buyer, nonce: payment.nonce };
    const evidence = await fakeChainReader().paymentEvidence(question, "safe");
    if (!evidence.ok) throw new Error(evidence.error.code);
    expect(await store.advance(operationId, "pending_verification", "not_charged")).toMatchObject({
      ok: false,
    });
    expect(await store.settle(operationId, evidence.value)).toMatchObject({
      value: { operation: { state: "pending_verification" } },
    });
    const head = { ...evidence.value.head, time: limits.validBefore };
    expect(await store.settle(operationId, { ...evidence.value, head })).toMatchObject({
      value: { operation: { state: "not_charged" } },
    });
    expect(await store.reserve(request)).toMatchObject({ value: { isNew: true } });
  });

  it("is refused by the journal itself when the time to submit is over", async () => {
    const store = fakeOperationStore(fakeClock(limits.submitBefore + 1n));
    const reserved = await store.reserve({
      profile: profileKey,
      entry: parseReference(entry),
      buyer,
    });
    if (!reserved.ok) throw new Error(reserved.error.code);
    const { operationId } = reserved.value.operation;
    await store.recordChecked(operationId, {
      orderId: "order-1",
      nonce: `0x${"a1".repeat(32)}`,
      value: 50_000n,
      seller,
      commitHash: snapshot.entry.commitHash,
      deadlines: limits,
    });
    await store.advance(operationId, "checked", "awaiting_consent");
    expect(await store.advance(operationId, "awaiting_consent", "submitted")).toMatchObject({
      error: { code: "order_expired" },
    });
  });
});
