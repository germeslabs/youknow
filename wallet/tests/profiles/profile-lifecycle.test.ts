import { describe, expect, it } from "vitest";
import { ok, refuse } from "#/contracts/public";
import type { Remaining } from "#/wallet/service/profile-lifecycle";
import { address, HOLD, otherAddress, profileId, setup, unwrap } from "./setup";

type App = ReturnType<typeof setup>;

/** Connected long ago, so payments no longer wait. */
async function connected(): Promise<App> {
  const app = setup();
  unwrap(await app.connect());
  app.waitOut();
  app.world.events.length = 0;
  return app;
}

/** The money has moved, the answer of the market was lost, and the node is down. */
async function withLostPayment() {
  const app = await connected();
  const { world } = app;
  world.submit = async () => {
    world.pay();
    world.isChainDown = true;
    return refuse("pending_verification");
  };
  const { operationId } = unwrap(await app.buy());
  expect(await app.status(operationId)).toMatchObject({ state: "pending_verification" });
  return { ...app, operationId };
}

describe("connecting", () => {
  it("is ready only after the address, the policies and the code were checked", async () => {
    const app = setup();
    expect(app.wallet().currentProfile(app.key())).toEqual(refuse("wallet_not_configured"));
    expect(await app.connect()).toEqual(ok("ready"));
    expect(app.wallet().currentProfile(app.key())).toMatchObject({
      ok: true,
      value: { address, state: "ready" },
    });
  });

  it.each<["policy_unverified" | "not_found", (app: App) => void]>([
    ["policy_unverified", ({ world }) => (world.hasCode = true)],
    ["not_found", ({ world }) => (world.accounts = [])],
  ])("ends with %s for a wrong address and stays off", async (code, change) => {
    const app = setup();
    change(app);
    expect(await app.connect()).toEqual(refuse(code));
    expect(app.wallet().view().state).toBe("choosing_address");
  });

  it("is blocked while the policies cannot be verified, and checks them again", async () => {
    const app = setup();
    app.world.policies = refuse("policy_unverified");
    expect(await app.connect()).toEqual(refuse("policy_unverified"));
    expect(app.wallet().view().state).toBe("blocked");
    app.world.policies = ok(undefined);
    expect(await app.wallet().recheck()).toEqual(ok("ready"));
  });

  it("goes on with an import that a restart has interrupted", async () => {
    const app = setup();
    unwrap(await app.wallet().importCredentials());
    expect(await app.restart()).toEqual(ok("choosing_address"));
    expect(await app.wallet().confirmAddress(app.generation(), address)).toEqual(ok("ready"));
  });

  it("does not take over another address from the store", async () => {
    const app = await connected();
    const active = { profile: app.key(), address: otherAddress };
    app.world.vault.read = () => ({ active, staged: undefined });
    expect(await app.restart()).toEqual(refuse("wallet_not_configured"));
    expect(app.wallet().view().state).toBe("blocked");
  });
});

describe("a disconnect", () => {
  it("is on the disk before anything else is stopped, and keeps the credentials", async () => {
    const app = await connected();
    expect(await app.wallet().disconnect(app.generation())).toEqual(
      ok({ state: "disabled", unresolved: [] }),
    );
    expect(app.world.events).toEqual(["save disabled", "end sessions", "withdraw"]);
    expect(app.world.vault.read(profileId).active?.address).toBe(address);
    expect(await app.buy()).toEqual(refuse("wallet_disabled"));
  });

  it("stays after a restart until the owner confirms the address again", async () => {
    const app = await connected();
    unwrap(await app.wallet().disconnect(app.generation()));
    expect(await app.restart()).toEqual(ok("disabled"));
    expect(await app.wallet().recheck()).toEqual(ok("disabled"));

    unwrap(await app.wallet().reconnect(app.generation()));
    expect(await app.restart()).toEqual(ok("disabled"));

    unwrap(await app.wallet().reconnect(app.generation()));
    expect(await app.wallet().confirmAddress(app.generation(), address)).toEqual(ok("ready"));
  });

  it("needs verified policies to be undone", async () => {
    const app = await connected();
    unwrap(await app.wallet().disconnect(app.generation()));
    unwrap(await app.wallet().reconnect(app.generation()));
    app.world.policies = refuse("policy_unverified");
    expect(await app.wallet().confirmAddress(app.generation(), address)).toEqual(
      refuse("policy_unverified"),
    );
    expect(app.wallet().view().state).toBe("blocked");
  });

  it("wins over a check that is still running", async () => {
    const app = await connected();
    app.wallet().suspend();
    app.world.whileVerifying = async () => {
      unwrap(await app.wallet().disconnect(app.generation()));
    };
    expect(await app.wallet().recheck()).toEqual(refuse("cancelled"));
    expect(app.wallet().view().state).toBe("disabled");
  });

  it("stops the wallet also when the disk fails, and says so", async () => {
    const app = await connected();
    app.world.isStorageBroken = true;
    expect(await app.wallet().disconnect(app.generation())).toEqual(refuse("storage_unavailable"));
    expect(app.world.events).toEqual(["end sessions", "withdraw"]);
    expect(await app.wallet().recheck()).toEqual(ok("disabled"));
    expect(await app.buy()).toEqual(refuse("wallet_disabled"));
    // As after a lock of the computer.
    expect(await app.wallet().start()).toEqual(ok("disabled"));
    expect(await app.buy()).toEqual(refuse("wallet_disabled"));

    app.world.isStorageBroken = false;
    unwrap(await app.wallet().disconnect(app.generation()));
    expect(await app.restart()).toEqual(ok("disabled"));
  });

  it("does not come back after a deletion that could not be saved", async () => {
    const app = await connected();
    app.world.isStorageBroken = true;
    expect(await app.wallet().remove(app.generation())).toEqual(refuse("storage_unavailable"));
    expect(await app.wallet().start()).toEqual(ok("delete_pending"));
    expect(await app.buy()).toEqual(refuse("delete_pending"));

    app.world.isStorageBroken = false;
    unwrap(await app.wallet().remove(app.generation()));
  });

  it("can end an import that was not finished, which can be taken up again", async () => {
    const app = setup();
    unwrap(await app.wallet().importCredentials());
    unwrap(await app.wallet().disconnect(app.generation()));
    expect(await app.restart()).toEqual(ok("disabled"));
    unwrap(await app.wallet().reconnect(app.generation()));
    expect(await app.wallet().confirmAddress(app.generation(), address)).toEqual(ok("ready"));
  });
});

it.each(["disconnect", "remove", "reconnect"] as const)(
  "%s from an older view changes nothing",
  async (action) => {
    const app = await connected();
    expect(await app.wallet()[action](app.generation() - 1)).toEqual(refuse("cancelled"));
    expect(app.wallet().view().state).toBe("ready");
  },
);

describe.each(["disconnect", "remove"] as const)("%s during a purchase", (action) => {
  it("ends it without a signature while the owner is asked", async () => {
    const app = await connected();
    app.world.decide = async () => {
      unwrap(await app.wallet()[action](app.generation()));
      return ok(undefined);
    };
    const { operationId } = unwrap(await app.buy());
    expect(app.world.events).not.toContain("sign");
    expect(app.world.events).not.toContain("submit");
    expect(await app.status(operationId)).toMatchObject({ state: "cancelled" });
  });

  it("keeps a signature back that comes later", async () => {
    const app = await connected();
    app.world.whileSigning = async () => {
      unwrap(await app.wallet()[action](app.generation()));
    };
    const { operationId } = unwrap(await app.buy());
    expect(app.world.events).toContain("sign");
    expect(app.world.events).not.toContain("submit");
    expect(await app.status(operationId)).toMatchObject({ state: "cancelled" });
  });

  it("shows a payment that was already sent, and the chain still settles it", async () => {
    const app = await connected();
    let stopped: unknown;
    app.world.submit = async () => {
      stopped ??= await app.wallet()[action](app.generation());
      app.world.pay();
      return refuse("pending_verification");
    };
    const { operationId } = unwrap(await app.buy());
    expect(stopped).toMatchObject({
      ok: true,
      value: { unresolved: [{ operationId, state: "submitted" }] },
    });
    expect(await app.status(operationId)).toMatchObject({ state: "verified" });
  });
});

it("a lock ends a running purchase", async () => {
  const app = await connected();
  app.world.decide = async () => {
    app.wallet().suspend();
    return ok(undefined);
  };
  const { operationId } = unwrap(await app.buy());
  expect(app.world.events).not.toContain("sign");
  expect(await app.status(operationId)).toMatchObject({ state: "cancelled" });
});

describe("an unfinished purchase", () => {
  it("survives a deletion, a restart and a new import, and is not paid twice", async () => {
    const { operationId, ...app } = await withLostPayment();
    const { world } = app;
    expect(await app.wallet().unresolved()).toMatchObject({ value: [{ operationId }] });
    expect(await app.wallet().remove(app.generation())).toMatchObject({
      ok: true,
      value: { state: "unconfigured", unresolved: [{ operationId }] },
    });
    unwrap(await app.restart());
    expect(await app.status(operationId)).toMatchObject({ state: "pending_verification" });

    world.isChainDown = false;
    unwrap(await app.connect());
    app.waitOut();
    expect(await app.maySpend()).toEqual(refuse("pending_verification"));
    // The same entry leads to the old operation and not to a second payment.
    expect(await app.buy()).toMatchObject({ ok: true, value: { operationId } });
    expect(await app.status(operationId)).toMatchObject({ state: "verified" });
    expect(await app.maySpend()).toEqual(ok(undefined));
    expect(world.events.filter((event) => event === "sign")).toHaveLength(1);
  });

  it("is settled from the chain without the wallet", async () => {
    const { operationId, ...app } = await withLostPayment();
    unwrap(await app.wallet().remove(app.generation()));
    app.world.isChainDown = false;
    expect(await app.restart()).toEqual(ok("unconfigured"));
    expect(await app.wallet().unresolved()).toEqual(ok([]));
    expect(await app.status(operationId)).toMatchObject({ state: "verified" });
  });

  it("needs a person when the payment and the purchase do not match", async () => {
    const { operationId, ...app } = await withLostPayment();
    unwrap(await app.wallet().remove(app.generation()));
    app.world.isChainDown = false;
    app.world.paid = { ...app.world.paid, isAccounted: false, purchase: { state: "not_bought" } };
    unwrap(await app.connect());
    app.waitOut();
    expect(await app.status(operationId)).toMatchObject({ state: "conflict" });
    expect(await app.maySpend()).toEqual(refuse("purchase_conflict"));
  });
});

describe("a deletion", () => {
  it("switches off first, and leaves neither credentials nor the address", async () => {
    const app = await connected();
    const generation = app.generation();
    expect(await app.wallet().remove(generation)).toEqual(
      ok({ state: "unconfigured", unresolved: [] }),
    );
    expect(app.world.events).toEqual([
      "save delete_pending",
      "end sessions",
      "withdraw",
      "unbind",
      "save delete_pending",
      "erase",
      "save unconfigured",
    ]);
    expect(await app.restart()).toEqual(ok("unconfigured"));
    expect(app.wallet().view()).toEqual({
      state: "unconfigured",
      generation,
      areKeysDamaged: false,
    });
  });

  it("does not touch another profile", async () => {
    const app = await connected();
    const { vault } = app.world;
    const other = unwrap(await vault.importCredentials("other"));
    unwrap(await vault.commitCredentials(other, otherAddress));
    unwrap(await app.wallet().remove(app.generation()));
    expect(vault.read("other").active).toEqual({ profile: other, address: otherAddress });
  });

  it.each<[string, (app: App) => void, (app: App) => void]>([
    [
      "the store is locked",
      ({ world }) => (world.vault.isLocked = true),
      ({ world }) => (world.vault.isLocked = false),
    ],
    [
      // The store shows nothing any more, so only its answer tells that something is left.
      "a part of the credentials is left",
      ({ world }) => (world.vault.isStuck = true),
      ({ world }) => (world.vault.isStuck = false),
    ],
    [
      "the entry in the agent client is left",
      ({ world }) => (world.bindings = refuse("internal")),
      ({ world }) => (world.bindings = ok(undefined)),
    ],
  ])("stays off while %s, and is finished after a restart", async (_, breakIt, repair) => {
    const app = await connected();
    breakIt(app);
    expect(await app.wallet().remove(app.generation())).toEqual(refuse("delete_pending"));
    expect(await app.restart()).toEqual(ok("delete_pending"));
    expect(await app.wallet().recheck()).toEqual(ok("delete_pending"));
    expect(await app.buy()).toEqual(refuse("delete_pending"));
    expect(await app.wallet().reconnect(app.generation())).toEqual(refuse("delete_pending"));
    expect(await app.wallet().disconnect(app.generation())).toEqual(refuse("delete_pending"));
    expect(await app.wallet().remove(app.generation())).toEqual(refuse("delete_pending"));
    repair(app);
    expect(await app.wallet().remove(app.generation())).toMatchObject({
      ok: true,
      value: { state: "unconfigured" },
    });
    expect(app.world.vault.read(profileId)).toEqual({ active: undefined, staged: undefined });
  });

  it.each<[string, Remaining, (app: App) => void]>([
    ["a part of the keys", "credentials", ({ world }) => (world.vault.isStuck = true)],
    ["a locked store", "credentials", ({ world }) => (world.vault.isLocked = true)],
    ["a missing store", "credentials", ({ world }) => (world.vault.isAbsent = true)],
    ["an entry", "client_entry", ({ world }) => (world.bindings = refuse("delete_pending"))],
    [
      "a missing store and an entry",
      "credentials_and_client_entry",
      ({ world }) => {
        world.vault.isAbsent = true;
        world.bindings = refuse("delete_pending");
      },
    ],
  ])("removes what it can and tells the window what is left: %s", async (_, remaining, breakIt) => {
    const app = await connected();
    expect(app.wallet().view().remaining).toBeUndefined();
    breakIt(app);
    expect(await app.wallet().remove(app.generation())).toEqual(refuse("delete_pending"));
    expect(app.wallet().view()).toMatchObject({ state: "delete_pending", remaining });
    expect(app.world.events).toContain("unbind");
    // The keys do not wait for the entry either.
    expect(app.world.vault.read(profileId).active === undefined).toBe(
      app.world.vault.isStuck || !remaining.startsWith("credentials"),
    );
  });

  it("removes the entries of a computer without a store and a wallet, and does not call it done", async () => {
    const app = setup();
    app.world.vault.isAbsent = true;
    expect(await app.wallet().start()).toEqual(refuse("storage_unavailable"));
    expect(await app.wallet().remove(app.generation())).toEqual(refuse("delete_pending"));
    expect(app.world.events).toContain("unbind");
    expect(app.wallet().view()).toMatchObject({
      state: "delete_pending",
      remaining: "credentials",
    });
    expect(await app.restart()).toEqual(ok("delete_pending"));

    app.world.vault.isAbsent = false;
    unwrap(await app.wallet().remove(app.generation()));
    expect(app.wallet().view()).toMatchObject({ state: "unconfigured", remaining: undefined });
  });

  it("erases nothing while it cannot be recorded", async () => {
    const app = await connected();
    app.world.isStorageBroken = true;
    expect(await app.wallet().remove(app.generation())).toEqual(refuse("storage_unavailable"));
    expect(app.world.events).not.toContain("erase");
    expect(await app.buy()).toEqual(refuse("delete_pending"));
  });

  it("covers an import that was not finished", async () => {
    const app = setup();
    unwrap(await app.wallet().importCredentials());
    app.world.vault.isStuck = true;
    expect(await app.wallet().remove(app.generation())).toEqual(refuse("delete_pending"));
    unwrap(await app.restart());
    app.world.vault.isStuck = false;
    unwrap(await app.wallet().remove(app.generation()));
    expect(app.world.vault.read(profileId).staged).toBeUndefined();
  });

  it("asked for twice at once ends deleted", async () => {
    const app = await connected();
    const generation = app.generation();
    const [first, second] = await Promise.all([
      app.wallet().remove(generation),
      app.wallet().remove(generation),
    ]);
    expect(first).toEqual(refuse("delete_pending"));
    expect(second).toMatchObject({ ok: true });
    expect(app.wallet().view().state).toBe("unconfigured");
  });
});

describe("damaged credentials", () => {
  async function damaged() {
    const { operationId, ...app } = await withLostPayment();
    app.world.isChainDown = false;
    app.world.paid = { ...app.world.paid, isAccounted: false, purchase: { state: "not_bought" } };
    app.world.vault.isDamaged = true;
    app.world.reads = 0;
    expect(await app.restart()).toEqual(refuse("storage_unavailable"));
    return { ...app, operationId };
  }

  it("block the wallet without a question to Coinbase", async () => {
    const app = await damaged();
    expect(app.wallet().view()).toMatchObject({ state: "blocked", areKeysDamaged: true });
    expect(app.world.reads).toBe(0);
    expect(await app.buy()).toEqual(refuse("storage_unavailable"));
    expect(await app.wallet().recheck()).toEqual(refuse("storage_unavailable"));
  });

  it("can be imported again, and the journal still knows the old payment", async () => {
    const app = await damaged();
    expect(await app.connect()).toEqual(ok("ready"));
    expect(app.wallet().view().areKeysDamaged).toBe(false);
    expect(await app.maySpend()).toEqual(refuse("pending_verification", Number(HOLD)));
    app.waitOut();
    expect(await app.maySpend()).toEqual(refuse("purchase_conflict"));
    expect(await app.status(app.operationId)).toMatchObject({ state: "conflict" });
  });

  it("stay as they are when the owner closes the file picker", async () => {
    const app = await damaged();
    app.world.vault.isLocked = true;
    expect(await app.wallet().importCredentials()).toEqual(refuse("wallet_locked"));
    expect(app.wallet().view()).toMatchObject({ state: "blocked", areKeysDamaged: true });
  });

  it("can be deleted", async () => {
    const app = await damaged();
    unwrap(await app.wallet().remove(app.generation()));
    expect(app.wallet().view()).toMatchObject({ state: "unconfigured", areKeysDamaged: false });
    expect(app.world.vault.read(profileId).active).toBeUndefined();
  });

  it("do not switch a disconnected wallet on", async () => {
    const app = await connected();
    unwrap(await app.wallet().disconnect(app.generation()));
    app.world.vault.isDamaged = true;
    expect(await app.wallet().reconnect(app.generation())).toEqual(refuse("storage_unavailable"));
    expect(app.wallet().view()).toMatchObject({ state: "blocked", areKeysDamaged: true });
    expect(await app.restart()).toEqual(ok("disabled"));
  });
});

it("the owner can have a blocked wallet checked again", async () => {
  const app = await connected();
  app.wallet().suspend();
  expect(await app.wallet().reconnect(app.generation())).toEqual(ok("ready"));
});

it("a blocked wallet with good credentials cannot be imported over", async () => {
  const app = await connected();
  app.wallet().suspend();
  expect(await app.wallet().importCredentials()).toEqual(refuse("wallet_locked"));
  expect(app.wallet().view().state).toBe("blocked");
});

describe("payments after an import", () => {
  it("wait until every earlier signature has ended", async () => {
    const app = setup();
    unwrap(await app.connect());
    const importedAt = app.world.clock.now();
    expect(await app.maySpend()).toEqual(refuse("pending_verification", Number(HOLD)));
    const { operationId } = unwrap(await app.buy());
    expect(await app.status(operationId)).toMatchObject({ reason: "pending_verification" });
    expect(app.world.events).not.toContain("ask");

    app.world.clock.advance(HOLD - 1n);
    expect(await app.maySpend()).toEqual(refuse("pending_verification", 1));
    app.world.clock.advance(1n);
    expect(await app.maySpend()).toEqual(ok(undefined));
    expect(app.world.spans).toEqual([{ from: importedAt - HOLD, until: importedAt + HOLD }]);
  });

  it("wait also after a restart, and only once", async () => {
    const app = setup();
    unwrap(await app.connect());
    expect(await app.restart()).toEqual(ok("ready"));
    expect(await app.maySpend()).toEqual(refuse("pending_verification", Number(HOLD)));
    app.waitOut();
    unwrap(await app.maySpend());
    unwrap(await app.restart());
    unwrap(await app.maySpend());
    expect(app.world.spans).toHaveLength(1);
  });

  it("need a person when nothing explains a payment on the chain", async () => {
    const app = await connected();
    app.world.spending = ok("unexplained");
    expect(await app.maySpend()).toEqual(refuse("purchase_conflict"));
    app.world.spending = refuse("chain_unavailable");
    expect(await app.maySpend()).toEqual(refuse("chain_unavailable"));
  });

  it("do not wait again after a disconnect of the same wallet", async () => {
    const app = await connected();
    unwrap(await app.maySpend());
    unwrap(await app.wallet().disconnect(app.generation()));
    unwrap(await app.wallet().reconnect(app.generation()));
    unwrap(await app.wallet().confirmAddress(app.generation(), address));
    expect(await app.maySpend()).toEqual(ok(undefined));
  });

  it("refuse a caller of an older generation", async () => {
    const app = await connected();
    const old = { ...app.key(), generation: app.generation() - 1 };
    expect(await app.wallet().maySpend(old)).toEqual(refuse("unbound"));
    expect(app.wallet().currentProfile(old)).toEqual(refuse("unbound"));
  });
});
