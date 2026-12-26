import { describe, expect, it } from "vitest";
import { parseReference, refuse } from "#/contracts/public";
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

  const request = { profile: profileKey, entry: parseReference(entry), buyer };
  const payment = {
    orderId: "order-1",
    nonce: `0x${"a1".repeat(32)}`,
    value: 50_000n,
    seller,
    commitHash: snapshot.entry.commitHash,
    deadlines: limits,
  } as const;

  const upperBuyer = `0x${"B1".repeat(20)}` as const;
  const upperMarket = `0x${request.entry.market.slice(2).toUpperCase()}` as const;
  const upperNonce = `0x${"A1".repeat(32)}` as const;

  it("reserves once across concurrent and repeated calls with equivalent hex", async () => {
    const store = fakeOperationStore();
    const other = {
      ...request,
      buyer: upperBuyer,
      entry: { ...request.entry, market: upperMarket },
    };
    const [first, second] = await Promise.all([store.reserve(request), store.reserve(other)]);
    if (!first.ok) throw new Error(first.error.code);
    expect(first.value.isNew).toBe(true);
    const repeat = { ok: true, value: { operation: first.value.operation, isNew: false } };
    expect(second).toEqual(repeat);
    expect(await store.reserve(other)).toEqual(repeat);
    expect(
      await store.reserve({ ...other, profile: { ...profileKey, profileId: "other" } }),
    ).toEqual(refuse("operation_in_progress"));
  });

  it("refuses the same buyer's live nonce in another case for a different entry", async () => {
    const store = fakeOperationStore();
    const first = await store.reserve(request);
    const second = await store.reserve({
      ...request,
      buyer: upperBuyer,
      entry: { ...request.entry, id: 8n },
    });
    if (!first.ok || !second.ok) throw new Error("Missing reservation");
    expect((await store.recordChecked(first.value.operation.operationId, payment)).ok).toBe(true);
    expect(
      await store.recordChecked(second.value.operation.operationId, {
        ...payment,
        nonce: upperNonce,
      }),
    ).toEqual(refuse("order_mismatch"));
  });

  it.each([
    ["buyer", { buyer: seller }],
    ["entry", { entry: { ...request.entry, id: 8n } }],
    ["market", { entry: { ...request.entry, market: seller } }],
    ["entry chain", { entry: { ...request.entry, chainId: 1 } }],
    ["block chain", { head: { ...snapshot.head, chainId: 1, time: validBefore + 1n } }],
    ["nonce", { nonce: snapshot.entry.commitHash }],
  ] as const)(
    "keeps the reservation when safe unused evidence has a different %s",
    async (_, mismatch) => {
      const store = fakeOperationStore();
      const reserved = await store.reserve(request);
      if (!reserved.ok) throw new Error(reserved.error.code);
      const { operationId } = reserved.value.operation;
      await store.recordChecked(operationId, payment);
      await store.advance(operationId, "checked", "awaiting_consent");
      await store.advance(operationId, "awaiting_consent", "submitted");
      const evidence = await fakeChainReader().paymentEvidence(
        {
          buyer: upperBuyer,
          entry: { ...request.entry, market: upperMarket },
          nonce: upperNonce,
        },
        "safe",
      );
      if (!evidence.ok) throw new Error(evidence.error.code);
      const expired = { ...evidence.value, head: { ...snapshot.head, time: validBefore + 1n } };
      const before = await store.read(operationId, profileKey);
      expect(await store.settle(operationId, { ...expired, ...mismatch })).toEqual(
        refuse("order_mismatch"),
      );
      expect(await store.read(operationId, profileKey)).toEqual(before);
      expect(await store.reserve(request)).toMatchObject({
        value: { isNew: false, operation: { operationId, state: "submitted" } },
      });
      expect(await store.settle(operationId, expired)).toMatchObject({
        value: { operation: { state: "not_charged" } },
      });
      expect(await store.reserve(request)).toMatchObject({ value: { isNew: true } });
    },
  );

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
    const reserved = await store.reserve(request);
    if (!reserved.ok) throw new Error(reserved.error.code);
    const { operationId } = reserved.value.operation;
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
    await store.recordChecked(operationId, payment);
    await store.advance(operationId, "checked", "awaiting_consent");
    expect(await store.advance(operationId, "awaiting_consent", "submitted")).toMatchObject({
      error: { code: "order_expired" },
    });
  });
});
