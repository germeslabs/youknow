import { describe, expect, it, vi } from "vitest";
import { refuse } from "#/contracts/public";
import type { PreparedPayment } from "#/wallet/signing";
import * as fakes from "../support/fakes";
import { buyer, caller, owner, payment, quote, setup, signWith, stranger } from "./setup";

type Setup = ReturnType<typeof setup>;
type World = Setup["world"];

const refusal = (code: string) => ({ ok: false, error: { code } });
const never = () => new Promise<never>(() => {});

/** What can happen before the question and while the owner thinks. */
const changes: { name: string; change: (world: World) => void; code: string }[] = [
  {
    name: "the wallet was locked",
    change: (world) => (world.isLocked = true),
    code: "wallet_locked",
  },
  {
    name: "the wallet was imported again",
    change: (world) => {
      world.profile = { ...world.profile, key: { ...world.profile.key, generation: 2 } };
    },
    code: "cancelled",
  },
  {
    name: "the wallet was switched off",
    change: (world) => (world.profile = { ...world.profile, state: "disabled" }),
    code: "cancelled",
  },
  {
    name: "Coinbase allows no payments to the market",
    change: (world) => {
      world.scope = { ...world.scope, revision: "2", payments: { markets: [], maxValue: 0n } };
    },
    code: "policy",
  },
];

const orderChanges: typeof changes = [
  {
    name: "payments wait after an import",
    change: (world) => (world.spending = refuse("pending_verification")),
    code: "pending_verification",
  },
  {
    name: "the owner lowered the limit",
    change: (world) => (world.profile = { ...world.profile, maxPrice: 49_999n }),
    code: "price_too_high",
  },
  {
    name: "the wallet has the forecast",
    change: (world) => (world.chain = { ...world.chain, hasBought: true }),
    code: "already_bought",
  },
  {
    name: "the copies sold out",
    change: (world) => {
      world.chain = { ...world.chain, entry: { ...world.chain.entry, copiesLeft: 0n } };
    },
    code: "not_for_sale",
  },
  {
    name: "it is too late to submit",
    change: (world) => {
      world.chain = { ...world.chain, head: { ...world.chain.head, time: 1_800_000_071n } };
    },
    code: "order_expired",
  },
  {
    name: "the nonce is used",
    change: (world) => (world.chain = { ...world.chain, isNonceUsed: true }),
    code: "order_mismatch",
  },
];

/** Applies a change while the window is open, and then the owner agrees. */
function whileAsking({ host, world }: Setup, change: (world: World) => void) {
  const { decide } = host;
  host.decide = async () => {
    change(world);
    return decide();
  };
}

describe("a payment", () => {
  it("shows the checked order once and signs exactly it", async () => {
    const { host, pay, timeouts } = setup();
    const result = await pay();
    if (!result.ok) throw new Error(result.error.code);
    const { order, signature } = result.value;
    expect(signature).toMatch(/^0x[0-9a-f]{128}1[bc]$/);
    expect(order.authorization.from).toBe(buyer);
    expect(host.asked).toEqual([
      {
        requestId: expect.stringMatching(/^[0-9a-f]{32}$/),
        caller,
        policyRevision: "policy-1",
        deadline: 1_800_000_070,
        action: {
          kind: "pay",
          orderId: "order-1",
          entry: fakes.entry,
          roundId: "3",
          seller: fakes.seller,
          commitHash: `0x${"c0".repeat(32)}`,
          usdc: fakes.usdc,
          authorization: {
            from: buyer,
            to: fakes.market,
            value: "50000",
            validAfter: "0",
            validBefore: "1800000095",
            nonce: `0x${"a1".repeat(32)}`,
          },
        },
      },
    ]);
    expect(host.signed).toEqual(host.asked);
    expect(host.events).toEqual(["ask", "sign"]);
    expect(timeouts.map(({ milliseconds }) => milliseconds)).toEqual([70_000]);
  });

  it("ends the consent before the authorization when both limits are the same second", async () => {
    const { host, pay, world } = setup();
    world.chain = { ...world.chain, round: { ...world.chain.round, start: 1_800_003_600n } };
    const farQuote = { ...quote, expiresAt: 1_800_000_095n };
    expect(await pay(undefined, { ...payment, quote: farQuote })).toMatchObject({ ok: true });
    expect(host.asked[0]?.deadline).toBe(1_800_000_094);
  });

  it.each([...changes, ...orderChanges])(
    "does not even ask when $name",
    async ({ change, code }) => {
      const { host, pay, world } = setup();
      change(world);
      expect(await pay()).toEqual(refusal(code === "policy" ? "policy_denied" : code));
      expect(host.events).toEqual([]);
    },
  );

  it.each([
    ...changes,
    ...orderChanges,
    {
      name: "the policy changed and would still allow it",
      change: (world: World) => (world.scope = { ...world.scope, revision: "policy-2" }),
      code: "policy_unverified",
    },
    {
      name: "a reorganization put another forecast behind the id",
      change: (world: World) => {
        const changed = { ...world.chain.entry, commitHash: `0x${"c1".repeat(32)}` as const };
        world.chain = { ...world.chain, entry: changed };
      },
      code: "order_mismatch",
    },
  ])("does not sign after the consent when $name", async ({ change, code }) => {
    const all = setup();
    whileAsking(all, change);
    expect(await all.pay()).toEqual(refusal(code === "policy" ? "policy_unverified" : code));
    expect(all.host.events).toEqual(["ask", "cancel"]);
    expect(all.host.cancelled).toEqual([all.host.asked[0]?.requestId]);
  });

  it("does not hand over a signature when the forecast changed while it was made", async () => {
    const { host, pay, world } = setup();
    host.signer = async (request) => {
      const changed = { ...world.chain.entry, commitHash: `0x${"c1".repeat(32)}` as const };
      world.chain = { ...world.chain, entry: changed };
      return signWith(owner)(request);
    };
    expect(await pay()).toEqual(refusal("order_mismatch"));
    expect(host.events).toEqual(["ask", "sign", "cancel"]);
  });

  it("asks once for one prepared order, also when it is used twice at the same time", async () => {
    const { coordinator, host, signal } = setup();
    const prepared = await coordinator.preparePayment(payment, signal);
    if (!prepared.ok) throw new Error(prepared.error.code);
    const results = await Promise.all([
      coordinator.signPayment(prepared.value, signal),
      coordinator.signPayment(prepared.value, signal),
    ]);
    expect(results.map(({ ok }) => ok)).toEqual([true, false]);
    expect(results[1]).toEqual(refusal("operation_in_progress"));
    const copy: PreparedPayment = { ...prepared.value };
    expect(await coordinator.signPayment(copy, signal)).toEqual(refusal("operation_in_progress"));
    expect(host.events).toEqual(["ask", "sign"]);
  });

  it("refuses a client that the system could not name", async () => {
    const { coordinator, host, signal } = setup();
    const unproven = { ...payment, caller: { ...caller, client: null } };
    expect(await coordinator.preparePayment(unproven, signal)).toEqual(refusal("unbound"));
    expect(host.events).toEqual([]);
  });

  it("does not ask while the market cannot deliver the forecast", async () => {
    const { host, pay } = setup();
    const listing = { ...payment.listing, envelopeReady: false };
    expect(await pay(undefined, { ...payment, listing })).toEqual(refusal("not_for_sale"));
    expect(host.events).toEqual([]);
  });

  it("does not see a quote that changes after the check", async () => {
    const { coordinator, signal } = setup();
    const changing = structuredClone(payment);
    const prepared = await coordinator.preparePayment(changing, signal);
    if (!prepared.ok) throw new Error(prepared.error.code);
    (changing.quote.typedData as { message: { value: string } }).message.value = "1000000";
    expect(await coordinator.signPayment(prepared.value, signal)).toMatchObject({ ok: true });
  });
});

/** Payments and openings end in the same ways. */
describe.each(["pay", "open"] as const)("stopping: %s", (kind) => {
  it("passes on that the owner declined", async () => {
    const all = setup();
    all.host.decide = async () => refuse("consent_declined");
    expect(await all[kind]()).toEqual(refusal("consent_declined"));
    expect(all.host.events).toEqual(["ask", "cancel"]);
  });

  const stops: { name: string; stop: (all: Setup, abort: () => void) => void; code: string }[] = [
    { name: "the caller cancels", stop: (_, abort) => abort(), code: "cancelled" },
    {
      name: "the computer is locked",
      stop: ({ coordinator }) => coordinator.invalidate("all"),
      code: "cancelled",
    },
    {
      name: "the profile changes",
      stop: ({ coordinator }) => coordinator.invalidate({ profileId: "buyer" }),
      code: "cancelled",
    },
    {
      name: "the client disconnects",
      stop: ({ coordinator }) => coordinator.invalidate({ connectionId: "connection-1" }),
      code: "cancelled",
    },
    {
      name: "the time is over",
      stop: ({ timeouts }) => timeouts[0]?.fire(),
      code: "consent_expired",
    },
  ];

  it.each(stops)("closes the window when $name", async ({ stop, code }) => {
    const all = setup();
    const controller = new AbortController();
    all.host.decide = never;
    const result = all[kind](controller.signal);
    await vi.waitFor(() => expect(all.host.events).toEqual(["ask"]));
    stop(all, () => controller.abort());
    expect(await result).toEqual(refusal(code));
    expect(all.host.events).toEqual(["ask", "cancel"]);
  });

  it.each(stops)("drops a late signature when $name", async ({ stop, code }) => {
    const all = setup();
    const controller = new AbortController();
    let finish = () => {};
    all.host.signer = async (request) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return signWith(owner)(request);
    };
    const result = all[kind](controller.signal);
    await vi.waitFor(() => expect(all.host.events).toEqual(["ask", "sign"]));
    stop(all, () => controller.abort());
    finish();
    expect(await result).toEqual(refusal(code));
    expect(all.host.events).toEqual(["ask", "sign", "cancel"]);
  });

  it("leaves the requests of others alone", async () => {
    const all = setup();
    const { decide } = all.host;
    all.host.decide = async () => {
      all.coordinator.invalidate({ profileId: "other" });
      all.coordinator.invalidate({ connectionId: "connection-2" });
      return decide();
    };
    expect(await all[kind]()).toMatchObject({ ok: true });
  });

  it("needs a proven isolation, before the question and after it", async () => {
    const readsOnly = { mode: "reads_only", reason: "unproven_isolation" } as const;
    const before = setup();
    before.host.mode = readsOnly;
    expect(await before[kind]()).toEqual(refusal("isolation_unverified"));
    expect(before.host.events).toEqual([]);
    const after = setup();
    whileAsking(after, () => (after.host.mode = readsOnly));
    expect(await after[kind]()).toEqual(refusal("isolation_unverified"));
    expect(after.host.events).toEqual(["ask", "cancel"]);
  });

  it("does not start when it is already cancelled", async () => {
    const all = setup();
    expect(await all[kind](AbortSignal.abort())).toEqual(refusal("cancelled"));
    expect(all.host.events).toEqual([]);
  });

  it("does not ask when no time is left", async () => {
    const all = setup();
    all.clock.advance(240n);
    expect(await all[kind]()).toEqual(refusal("consent_expired"));
    expect(all.host.events).toEqual([]);
  });

  it("voids the decision when the native side fails, without its text", async () => {
    const all = setup();
    all.host.signer = () => Promise.reject(new Error(fakes.marker.walletSecret));
    expect(await all[kind]()).toEqual(refusal("internal"));
    expect(all.host.events).toEqual(["ask", "sign", "cancel"]);
  });

  it("refuses a signature of another key", async () => {
    const all = setup();
    all.host.signer = signWith(stranger);
    expect(await all[kind]()).toEqual(refusal("provider_unavailable"));
    expect(all.host.events).toEqual(["ask", "sign", "cancel"]);
  });
});

describe("an opening", () => {
  it.each<{ name: string; change: (world: World) => void; code: string }>([
    {
      name: "the purchase is gone",
      change: (world) => (world.chain = { ...world.chain, hasBought: false }),
      code: "not_bought",
    },
    {
      name: "the round has not started in this history",
      change: (world) => {
        const round = { ...world.chain.round, start: world.chain.head.time + 1n };
        world.chain = { ...world.chain, round };
      },
      code: "chain_unavailable",
    },
    {
      name: "the text has expired by the time of the block",
      change: (world) => {
        world.chain = { ...world.chain, head: { ...world.chain.head, time: 1_800_000_240n } };
      },
      code: "consent_expired",
    },
  ])("ends without a signature when $name", async ({ change, code }) => {
    const duringConsent = setup();
    whileAsking(duringConsent, change);
    expect(await duringConsent.open()).toEqual(refusal(code));
    expect(duringConsent.host.events).toEqual(["ask", "cancel"]);

    const duringSigning = setup();
    duringSigning.host.signer = async (request) => {
      change(duringSigning.world);
      return signWith(owner)(request);
    };
    expect(await duringSigning.open()).toEqual(refusal(code));
    expect(duringSigning.host.events).toEqual(["ask", "sign", "cancel"]);
  });

  it("signs the six lines built from the fields and shows who gets the forecast", async () => {
    const { host, open, timeouts } = setup();
    expect(await open()).toMatchObject({ ok: true });
    expect(host.signed).toEqual([
      {
        requestId: expect.stringMatching(/^[0-9a-f]{32}$/),
        caller,
        policyRevision: "policy-1",
        deadline: 1_800_000_240,
        action: { kind: "open", entry: fakes.entry, buyer, expiresAt: "1800000240" },
      },
    ]);
    expect(host.asked).toEqual(host.signed);
    expect(timeouts[0]?.milliseconds).toBe(240_000);
  });

  it("works for a market that takes no more payments", async () => {
    const { open, world } = setup();
    world.scope = { ...world.scope, payments: { markets: [], maxValue: 0n } };
    expect(await open()).toMatchObject({ ok: true });
  });

  it("does not ask for a market that the policy does not open", async () => {
    const { host, open, world } = setup();
    world.scope = { ...world.scope, openings: { markets: [] } };
    expect(await open()).toEqual(refusal("policy_denied"));
    expect(host.events).toEqual([]);
  });

  it.each(changes)("does not sign after the consent when $name", async ({ change, code }) => {
    const all = setup();
    whileAsking(all, change);
    expect(await all.open()).toEqual(refusal(code === "policy" ? "policy_unverified" : code));
    expect(all.host.events).toEqual(["ask", "cancel"]);
  });
});
