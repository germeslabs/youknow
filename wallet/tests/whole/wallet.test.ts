import { describe, expect, it, vi } from "vitest";
import { entry } from "../support/fakes";
import { buyer, startWallet } from "./host";

vi.setConfig({ testTimeout: 60_000 });

type Wallet = Awaited<ReturnType<typeof startWallet>>;
type Agent = Awaited<ReturnType<Wallet["startAgent"]>>;
const input = { entry, maxPrice: "50000" };

const statusOf = (agent: Agent, operationId: unknown) =>
  agent.call("get_purchase_status", { operationId });
const until = (agent: Agent, operationId: unknown, state: string) =>
  vi.waitFor(async () => expect(await statusOf(agent, operationId)).toMatchObject({ state }), {
    timeout: 20_000,
    interval: 50,
  });
const submits = ({ world }: Wallet) => world.lines().filter((line) => line.startsWith("submit"));
/** An owner who thinks until the test goes on. */
function thinkingOwner({ app }: Wallet) {
  let agree = () => {};
  app.decide = () => new Promise((resolve) => (agree = () => resolve("approve")));
  return {
    asked: () => vi.waitFor(() => expect(app.asked).toHaveLength(1), 10_000),
    agree: () => agree(),
  };
}
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 500));

async function ready() {
  const wallet = await startWallet();
  await wallet.setUp();
  return { wallet, agent: await wallet.startAgent() };
}

describe("the usual way", () => {
  it("reads the market, connects a wallet, buys once and opens the forecast", async () => {
    const wallet = await startWallet();
    const { app, world } = wallet;
    const agent = await wallet.startAgent();
    expect(await agent.call("get_rules")).not.toHaveProperty("refused");
    expect((await agent.call("list_rounds")).rounds).toHaveLength(2);
    expect(await agent.call("setup_wallet")).toEqual({ state: "unconfigured" });
    expect(await agent.call("buy_forecast", input)).toEqual({ refused: "wallet_not_configured" });

    await wallet.setUp();
    expect(await agent.call("get_wallet")).toMatchObject({
      state: "ready",
      address: buyer,
      canBuy: true,
      checks: { address: true, policy: true, signature: true },
    });
    app.keysUsed.length = 0;
    const { operationId } = await agent.call("buy_forecast", input);
    await until(agent, operationId, "verified");
    // The keys for signing leave the store once. Reading must not need the owner: it happens many times.
    expect(app.keysUsed.filter((use) => use === "sign")).toHaveLength(1);
    process.stderr.write(`KEYS ${app.keysUsed.join(" ")}\n`);
    expect(app.asked).toHaveLength(1);
    expect(app.asked[0]?.action).toMatchObject({ kind: "pay", entry });
    expect(app.signatures).toHaveLength(1);
    expect(submits(wallet)).toHaveLength(1);

    // A second agent finds the same purchase and pays nothing.
    const other = await wallet.startAgent();
    expect(await other.call("buy_forecast", input)).toEqual({ operationId, state: "verified" });
    expect(await agent.call("open_forecast", { entry })).toMatchObject({ state: "wait" });
    expect(app.signatures).toHaveLength(1);

    world.set({ now: world.get().start + 10 });
    expect(await agent.call("open_forecast", { entry })).toMatchObject({
      state: "open",
      entry,
      forecast: [{ probability: 6200 }, { probability: 4500 }],
    });
    expect(app.asked.map(({ action }) => action.kind)).toEqual(["pay", "open"]);
    expect(app.signatures).toHaveLength(2);
  });

  it("waits after an import, because the keys may have signed before", async () => {
    const { wallet, agent } = await ready();
    wallet.world.set({ now: wallet.world.get().now - 390 });
    const { operationId } = await agent.call("buy_forecast", input);
    await until(agent, operationId, "refused");
    expect(await statusOf(agent, operationId)).toMatchObject({ reason: "pending_verification" });
    expect(wallet.app.asked).toEqual([]);
  });

  it("buys nothing while it is not proven that only the app can sign", async () => {
    const wallet = await startWallet({ isProven: false });
    await wallet.setUp();
    const agent = await wallet.startAgent();
    expect(await agent.call("get_wallet")).toMatchObject({
      state: "blocked",
      canBuy: false,
      checks: { address: true, policy: true, signature: false },
    });
    expect(await agent.call("buy_forecast", input)).toEqual({ refused: "isolation_unverified" });
    expect(await agent.call("open_forecast", { entry })).toEqual({
      refused: "isolation_unverified",
    });
    expect(wallet.app.asked).toEqual([]);
  });
});

describe("the purchase stops before the signature", () => {
  it("when the owner refuses, and a new one may follow", async () => {
    const { wallet, agent } = await ready();
    const { app } = wallet;
    app.decide = async () => "consent_declined";
    const first = await agent.call("buy_forecast", input);
    await until(agent, first.operationId, "cancelled");
    expect(await statusOf(agent, first.operationId)).toMatchObject({ reason: "consent_declined" });
    expect([app.signatures, submits(wallet)]).toEqual([[], []]);

    app.decide = async () => "approve";
    const second = await agent.call("buy_forecast", input);
    expect(second.operationId).not.toBe(first.operationId);
    await until(agent, second.operationId, "verified");
    expect(submits(wallet)).toHaveLength(1);
  });

  it("when the agent leaves while the owner thinks", async () => {
    const { wallet, agent } = await ready();
    const prompt = thinkingOwner(wallet);
    const { operationId } = await agent.call("buy_forecast", input);
    await prompt.asked();
    agent.leave();
    await until(agent, operationId, "cancelled");
    prompt.agree();
    await aMoment();
    expect([wallet.app.signatures, submits(wallet)]).toEqual([[], []]);
    expect(wallet.app.withdrawn).toContainEqual(expect.objectContaining({ scope: "request" }));
  });

  it("when the agent leaves while the owner thinks about an opening", async () => {
    const { wallet, agent } = await ready();
    const { operationId } = await agent.call("buy_forecast", input);
    await until(agent, operationId, "verified");
    wallet.world.set({ now: wallet.world.get().start + 10 });
    wallet.app.asked.length = 0;
    const prompt = thinkingOwner(wallet);
    void agent.call("open_forecast", { entry }).catch(() => {});
    await prompt.asked();
    agent.leave();
    await vi.waitFor(() => expect(wallet.app.withdrawn).not.toEqual([]));
    prompt.agree();
    await aMoment();
    expect(wallet.app.signatures).toHaveLength(1);
    expect(wallet.world.lines()).not.toContain("open");
  });

  it.each(["disconnect", "delete"])("with %s in the window", async (kind) => {
    const { wallet, agent } = await ready();
    const prompt = thinkingOwner(wallet);
    const { operationId } = await agent.call("buy_forecast", input);
    await prompt.asked();
    await wallet.press({ kind });
    await wallet.untilState(kind === "delete" ? "unconfigured" : "disabled");
    prompt.agree();
    await until(agent, operationId, "cancelled");
    await aMoment();
    expect([wallet.app.signatures, submits(wallet)]).toEqual([[], []]);
    expect(await agent.call("buy_forecast", input)).toEqual({
      refused: kind === "delete" ? "wallet_not_configured" : "wallet_disabled",
    });
  });

  it("when the store is locked while the owner thinks, and works again after the unlock", async () => {
    const { wallet, agent } = await ready();
    const prompt = thinkingOwner(wallet);
    const { operationId } = await agent.call("buy_forecast", input);
    await prompt.asked();
    await wallet.lock();
    await wallet.untilState("blocked");
    prompt.agree();
    await until(agent, operationId, "cancelled");
    expect(await agent.call("buy_forecast", input)).toEqual({ refused: "wallet_locked" });
    expect([wallet.app.signatures, submits(wallet)]).toEqual([[], []]);

    wallet.app.isLocked = false;
    wallet.app.decide = async () => "approve";
    await wallet.press({ kind: "reconnect" });
    await wallet.untilState("ready");
    const again = await agent.call("buy_forecast", input);
    await until(agent, again.operationId, "verified");
    expect(submits(wallet)).toHaveLength(1);
  });

  it.each(["agent", "delete", "locked"])(
    "and a signature that comes after the end is not sent: %s",
    async (cause) => {
      const { wallet, agent } = await ready();
      let finish = () => {};
      const signing = new Promise<void>((started) => {
        wallet.app.whileSigning = () => {
          started();
          return new Promise((resolve) => (finish = resolve));
        };
      });
      const { operationId } = await agent.call("buy_forecast", input);
      await signing;
      if (cause === "agent") agent.leave();
      else if (cause === "locked") await wallet.lock();
      else await wallet.press({ kind: "delete" });
      await until(agent, operationId, "cancelled");
      finish();
      await aMoment();
      expect(submits(wallet)).toEqual([]);
      expect(await statusOf(agent, operationId)).toMatchObject({ state: "cancelled" });
    },
  );
});

describe("a payment that was sent stays visible", () => {
  const sent = async (onSubmit: "lose" | "never") => {
    const { wallet, agent } = await ready();
    wallet.world.set({ onSubmit, safeLag: 60 });
    const { operationId } = await agent.call("buy_forecast", input);
    await vi.waitFor(() => expect(submits(wallet).length).toBeGreaterThan(0), 10_000);
    return { wallet, agent, operationId };
  };

  it.each(["disconnect", "delete"])("after %s", async (kind) => {
    const { wallet, agent, operationId } = await sent("lose");
    // The window warns the owner before the button is pressed.
    await vi.waitFor(() => expect(wallet.app.views.at(-1)?.unresolved).toHaveLength(1), 10_000);
    await wallet.press({ kind });
    await wallet.untilState(kind === "delete" ? "unconfigured" : "disabled");
    wallet.world.set({ now: wallet.world.get().now + 400 });
    await until(agent, operationId, "verified");
    await vi.waitFor(() => expect(wallet.app.views.at(-1)?.unresolved).toEqual([]), 10_000);
    expect(wallet.app.signatures).toHaveLength(1);
  });

  it("after a lock", async () => {
    const { wallet, agent, operationId } = await sent("never");
    await wallet.lock();
    await wallet.untilState("blocked");
    expect((await statusOf(agent, operationId)).state).toMatch(/submitted|pending_verification/);
    wallet.world.set({ now: wallet.world.get().start + 400 });
    await until(agent, operationId, "not_charged");
    expect(wallet.app.signatures).toHaveLength(1);
  });
});

describe("the service dies in the middle of a purchase", () => {
  it("while the owner thinks: nothing was signed, and a new purchase works", async () => {
    const { wallet, agent } = await ready();
    const prompt = thinkingOwner(wallet);
    const { operationId } = await agent.call("buy_forecast", input);
    await prompt.asked();
    await wallet.kill();
    expect(await agent.call("get_wallet")).toEqual({ refused: "service_unavailable" });
    prompt.agree();
    await wallet.restart();
    await wallet.untilState("ready");
    await until(agent, operationId, "cancelled");
    expect([wallet.app.signatures, submits(wallet)]).toEqual([[], []]);

    wallet.app.decide = async () => "approve";
    const again = await agent.call("buy_forecast", input);
    await until(agent, again.operationId, "verified");
    expect(submits(wallet)).toHaveLength(1);
  });

  it("after the payment: the chain shows it, and nothing is signed or sent again", async () => {
    const { wallet, agent } = await ready();
    // The market has paid and still answers with an error, so the service is repeating the order.
    wallet.world.set({ onSubmit: "lose" });
    const { operationId } = await agent.call("buy_forecast", input);
    await vi.waitFor(() => expect(wallet.world.paid()).toBeDefined(), 10_000);
    await wallet.kill();
    const before = submits(wallet).length;
    await wallet.restart();
    await wallet.untilState("ready");
    await until(agent, operationId, "verified");
    expect(await agent.call("buy_forecast", input)).toEqual({ operationId, state: "verified" });
    expect(submits(wallet)).toHaveLength(before);
    expect(wallet.app.signatures).toHaveLength(1);
  });

  it("before the market did anything: the entry is held until the signature has ended", async () => {
    const { wallet, agent } = await ready();
    wallet.world.set({ onSubmit: "never" });
    const { operationId } = await agent.call("buy_forecast", input);
    await vi.waitFor(() => expect(submits(wallet).length).toBeGreaterThan(0), 10_000);
    await wallet.kill();
    await wallet.restart();
    await wallet.untilState("ready");
    expect(await agent.call("buy_forecast", input)).toEqual({
      operationId,
      state: "pending_verification",
    });
    expect(wallet.app.signatures).toHaveLength(1);
    wallet.world.set({ now: wallet.world.get().now + 400 });
    await until(agent, operationId, "not_charged");
  });
});

it("without the journal a wallet that was connected stays blocked", async () => {
  const { wallet, agent } = await ready();
  await wallet.kill();
  wallet.removeJournal();
  await wallet.restart();
  await wallet.untilState("blocked");
  expect(await agent.call("buy_forecast", input)).toEqual({ refused: "storage_unavailable" });
});
