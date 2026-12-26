import { describe, expect, it } from "vitest";
import {
  canMovePurchase,
  describeError,
  errorTexts,
  formatReference,
  holdsReservation,
  mayHaveCharged,
  ok,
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
  connectionId,
  fakeNativeHost,
  fakeSignCall,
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

describe("the stand-in for the native host keeps the promises of the interface", () => {
  const caller = { connectionId, client: "codex", profile: profileKey } as const;
  const request: ApprovalRequest<"open"> = {
    requestId: "request-1",
    caller,
    policyRevision: policyScope.revision,
    deadline: 100n,
    action: { kind: "open", opening: { message: "youknow open" } as unknown as CheckedOpening },
  };
  const sign = { kind: "sign", request } as const;
  const { signal } = new AbortController();

  async function configuredHost() {
    const host = fakeNativeHost();
    expect(await host.importCredentials(profileKey.profileId)).toEqual(ok(profileKey));
    expect(await host.commitCredentials(profileKey, buyer)).toEqual(ok(undefined));
    return host;
  }

  it.each(["rotate", "erase"] as const)(
    "voids consent when credentials change (%s)",
    async (change) => {
      const host = await configuredHost();
      expect(await host.requestApproval(request, signal)).toEqual(ok({ expiresAt: 100n }));
      if (change === "rotate") {
        const next = { ...profileKey, generation: 2 };
        expect(await host.importCredentials(profileKey.profileId)).toEqual(ok(next));
        expect(await host.commitCredentials(next, buyer)).toEqual(ok(undefined));
      } else {
        expect(await host.eraseCredentials(profileKey)).toEqual(ok(undefined));
      }
      expect(await host.openCdp(sign)).toEqual(refuse("unbound"));
      expect(await host.requestApproval(request, signal)).toEqual(refuse("unbound"));
      expect(host.opened).toEqual([]);
    },
  );

  it("stops an already opened signing connection when the active credentials are erased", async () => {
    const host = await configuredHost();
    await host.requestApproval(request, signal);
    const opened = await host.openCdp(sign);
    if (!opened.ok) throw new Error(opened.error.code);
    await host.eraseCredentials(profileKey);
    expect(await opened.value.exchange(fakeSignCall(request.requestId))).toEqual(
      refuse("provider_unavailable"),
    );
  });

  it("one approval opens one signing connection", async () => {
    const host = await configuredHost();
    expect(await host.requestApproval(request, signal)).toEqual(ok({ expiresAt: 100n }));
    expect((await host.openCdp(sign)).ok).toBe(true);
    expect(await host.openCdp(sign)).toEqual(refuse("cancelled"));
    expect(host.opened).toEqual(["sign"]);
  });

  it("another request than the approved one signs nothing, and the approval is gone", async () => {
    const host = await configuredHost();
    await host.requestApproval(request, signal);
    const changed = { ...request, policyRevision: "policy-2" };
    expect(await host.openCdp({ kind: "sign", request: changed })).toEqual(refuse("cancelled"));
    expect(await host.openCdp(sign)).toEqual(refuse("cancelled"));
  });

  it("a lock between the approval and the signature stops it, also after the unlock", async () => {
    const host = await configuredHost();
    expect(await host.requestApproval(request, signal)).toEqual(ok({ expiresAt: 100n }));
    host.lock(true);
    expect(await host.openCdp(sign)).toEqual(refuse("wallet_locked"));
    host.lock(false);
    expect(await host.openCdp(sign)).toEqual(refuse("cancelled"));
    expect(host.opened).toEqual([]);
  });

  it("a staged set becomes active only with its own generation", async () => {
    const host = fakeNativeHost();
    const staged = await host.importCredentials("buyer");
    if (!staged.ok) throw new Error(staged.error.code);
    expect(await host.commitCredentials({ ...staged.value, generation: 9 }, buyer)).toEqual(
      refuse("unbound"),
    );
    await host.commitCredentials(staged.value, buyer);
    expect(await host.credentialState("buyer")).toEqual({
      ok: true,
      value: { active: { profile: staged.value, address: buyer }, staged: undefined },
    });
  });
});
