import { describe, expect, it } from "vitest";
import {
  canMovePurchase,
  describeError,
  errorTexts,
  formatReference,
  holdsReservation,
  mayHaveCharged,
  parseReference,
  publicTools,
  purchaseMoves,
  type PurchaseState,
  purchaseStates,
  refuse,
  toolContracts,
  walletTools,
} from "#/contracts/public";
import {
  buyer,
  fakeApprovalService,
  fakeSecretStore,
  marker,
  policyScope,
  profileKey,
} from "../support/fakes";
import type { ApprovalRequest, CheckedOpening } from "#/contracts/service";

describe("tools", () => {
  it("are eight, and each is answered by one process", () => {
    expect([...publicTools, ...walletTools].toSorted()).toEqual(
      Object.keys(toolContracts).toSorted(),
    );
    expect(Object.keys(toolContracts)).toHaveLength(8);
  });
  it.each(Object.entries(toolContracts))("%s refuses an unknown argument", (_, { input }) => {
    const known = {
      entry: `1/0x${"0".repeat(40)}/1`,
      round: `1/0x${"0".repeat(40)}/1`,
      maxPrice: "1",
    };
    const valid = Object.fromEntries(Object.entries(known).filter(([name]) => name in input.shape));
    if ("operationId" in input.shape) valid.operationId = `op_${"0".repeat(32)}`;
    expect(input.safeParse(valid).success).toBe(true);
    expect(input.safeParse({ ...valid, wallet: "0x" }).success).toBe(false);
  });
});

describe("references", () => {
  it("keep their value and get lowercase addresses", () => {
    const text = `84532/0x${"AB".repeat(20)}/123456789012345678`;
    expect(formatReference(parseReference(text))).toBe(text.toLowerCase());
  });
  it.each(["7", "84532/0x12/7", `84532/0x${"0".repeat(40)}/0`, `84532/0x${"0".repeat(40)}/7\n`])(
    "refuse %j",
    (text) => {
      expect(() => parseReference(text)).toThrow();
    },
  );
});

describe("a purchase", () => {
  const isAfterHandover = (state: PurchaseState) => mayHaveCharged(state);
  it("never goes back to a state before the signature was handed over", () => {
    for (const from of purchaseStates.filter(isAfterHandover)) {
      for (const to of purchaseMoves[from])
        expect(isAfterHandover(to) || to === "not_charged", `${from} ${to}`).toBe(true);
    }
  });
  it("cannot be handed over without the consent of the owner", () => {
    expect(purchaseStates.filter((from) => canMovePurchase(from, "submitted"))).toEqual([
      "awaiting_consent",
    ]);
  });
  it("frees its entry only when nothing was charged", () => {
    expect(purchaseStates.filter((state) => !holdsReservation(state))).toEqual([
      "refused",
      "cancelled",
      "not_charged",
    ]);
  });
});

it("tells the model only texts from our own list", () => {
  expect(describeError(refuse("rate_limited", 60).error)).toEqual({
    error: { code: "rate_limited", message: errorTexts.rate_limited, retryAfterSeconds: 60 },
  });
});

describe("the stand-ins keep the promises of the interfaces", () => {
  it("a read never gets the Wallet Secret, and a locked store gives nothing", async () => {
    const store = fakeSecretStore();
    expect(await store.stage(profileKey, marker)).toEqual({ ok: true, value: profileKey });
    const names = { ok: true, value: ["keyId", "keySecret"] };
    const listNames = async (lent: object) => Object.keys(lent);
    expect(await store.withSecrets(profileKey, "read_account", listNames)).toEqual(names);
    expect(await store.withSecrets(profileKey, "sign", listNames)).toEqual(
      refuse("wallet_not_configured"),
    );
    await store.commit(profileKey, buyer);
    expect(await store.withSecrets(profileKey, "read_account", listNames)).toEqual(names);
    store.lock(true);
    expect(await store.withSecrets(profileKey, "sign", async () => 1)).toEqual(
      refuse("wallet_locked"),
    );
  });

  it("an approval works once, and not for another generation, policy or time", async () => {
    const caller = { connectionId: "connection-1", client: "codex", profile: profileKey } as const;
    const opening = { message: "youknow open" } as unknown as CheckedOpening;
    const request: ApprovalRequest<"open"> = {
      requestId: "request-1",
      caller,
      policyRevision: policyScope.revision,
      deadline: 100n,
      action: { kind: "open", opening },
    };
    const now = { time: 100n, caller, policyRevision: policyScope.revision };
    const attempts = [
      { now, codes: [undefined, "cancelled"] },
      { now: { ...now, time: 101n }, codes: ["consent_expired", "cancelled"] },
      { now: { ...now, policyRevision: "policy-2" }, codes: ["cancelled"] },
      {
        now: { ...now, caller: { ...caller, profile: { ...profileKey, generation: 2 } } },
        codes: ["cancelled"],
      },
    ];
    for (const attempt of attempts) {
      const service = fakeApprovalService();
      const approval = await service.ask(request, new AbortController().signal);
      if (!approval.ok) throw new Error(approval.error.code);
      const codes = attempt.codes.map(() => {
        const used = service.consume(approval.value, attempt.now);
        return used.ok ? undefined : used.error.code;
      });
      expect(codes).toEqual(attempt.codes);
    }
  });
});
