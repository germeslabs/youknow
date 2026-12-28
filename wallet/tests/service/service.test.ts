import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  formatReference,
  ok,
  refuse,
  type Result,
  type View,
  viewSchema,
} from "#/contracts/public";
import type { WalletProvider } from "#/contracts/service";
import { type Connection, connectIpc, createFrameReader, encodeFrame } from "#/ipc";
import { MAX_HOST_FRAME_BYTES } from "#/ipc/host";
import { HELLO_TIMEOUT_MS } from "#/wallet/service/agents";
import { absentParts } from "#/wallet/service/absent-parts";
import { createOpenForecast } from "#/wallet/service/open-forecast";
import { createParts } from "#/wallet/service/parts";
import { type ServiceParts, startService } from "#/wallet/service/service";
import { openJournal } from "#/wallet/storage";
import { openProfileStore } from "#/wallet/storage/profiles";
import { watchJournal } from "#/wallet/service/watch-journal";
import { connectionPair } from "#test/connection";
import { advanceTo, entry as paidEntry, open, paid, reserve } from "../recovery/support";
import {
  buyer,
  entry,
  fakeChainReader,
  fakeClock,
  fakeMarketService,
  fakePolicyVerifier,
  fakeWalletProvider,
  marker,
  profileKey,
  seller,
  snapshot,
} from "#test/fakes";

type Message = Record<string, unknown> & { op: string; payload: Record<string, unknown> };
type Reply = { ok: true; result: unknown } | { ok: false; error: { code: string } };

const { installationId } = profileKey;
const profile = { installationId, profileId: "buyer" };
const provider = (overrides: Partial<WalletProvider> = {}) => ({
  provider: () => ({ ...fakeWalletProvider(), ...overrides }),
  policies: () => fakePolicyVerifier(),
});
const stored = { active: { profile: profileKey, address: buyer }, staged: null };
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function newFolder() {
  const folder = mkdtempSync(join(tmpdir(), "youknow-service-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** The real parts on files in a new folder. `isConnected` stands for a wallet that the owner has chosen earlier. */
function partsIn(isConnected: boolean, folder = newFolder()): ServiceParts {
  const clock = fakeClock(snapshot.head.time);
  const chain = { ...fakeChainReader(), reviewSpending: async () => ok("clear" as const) };
  const parts = createParts({
    folder,
    chain,
    rules: { get_rules: async () => refuse("market_unavailable") },
    market: fakeMarketService(),
    clock,
    wait: async () => {},
    hasTestSignature: false,
    ...absentParts,
    openForecast: (opening) =>
      createOpenForecast({ ...opening, chain, market: fakeMarketService() }),
  });
  if (isConnected) {
    // A start without a saved profile makes the journal, as the first start of the app does.
    openJournalOnce(folder, clock);
    const store = openProfileStore({ path: join(folder, "profiles.sqlite"), clock });
    if (!store.ok) throw new Error(store.error.code);
    const { generation } = profileKey;
    const saved = { ...profile, generation, state: "connected", address: buyer } as const;
    store.value.save({ ...saved, heldSince: undefined });
    store.value.close();
  }
  return parts;
}
function openJournalOnce(folder: string, clock: ReturnType<typeof fakeClock>) {
  const journal = openJournal({ path: join(folder, "journal.sqlite"), mayCreate: true, clock });
  if (!journal.ok) throw new Error(journal.error.code);
  journal.value.close();
}

/** Plays the native host by hand: Rust has the same part in `desktop/crates/host`. */
async function startHost(
  answers: Record<string, unknown> = {},
  parts: Partial<ServiceParts> = {},
  chunkBytes?: number,
) {
  const [serviceEnd, hostEnd] = connectionPair(chunkBytes);
  const binding = "b1".repeat(32);
  const asked: Message[] = [];
  const views: View[] = [];
  const waiting = new Map<string, (reply: Reply) => void>();
  const agents = new Map<string, Connection>();
  const table: Record<string, unknown> = {
    credential_state: { active: null, staged: null },
    readiness: { mode: "reads_only", reason: "unproven_isolation" },
    ...answers,
  };
  let committed = () => {};
  const onCommit = (then: () => void) => {
    committed = then;
  };
  const send = (message: object) =>
    hostEnd.send(encodeFrame({ v: 1, binding, ...message }, MAX_HOST_FRAME_BYTES));

  const read = createFrameReader(MAX_HOST_FRAME_BYTES);
  hostEnd.onData((bytes) => {
    for (const message of read(bytes) as (Message & Reply & { id: string })[]) {
      const { id, op, payload } = message;
      if ("ok" in message) {
        waiting.get(id)?.(message);
        continue;
      }
      asked.push(message);
      if (op === "publish_view") views.push(viewSchema.parse(payload.view));
      const connection = agents.get(payload.connectionId as string);
      if (op === "commit_credentials") committed();
      if (op === "agent_send") connection?.send(encodeFrame(payload.message));
      if (op === "agent_close") connection?.close();
      const answer = table[op] ?? {};
      if (answer === "never") continue;
      if (typeof answer === "string") send({ id, op, ok: false, error: { code: answer } });
      else send({ id, op, ok: true, result: answer });
    }
  });
  const onEnd = vi.fn();
  const { active } = (answers.credential_state ?? {}) as { active?: unknown };
  const isConnected = active === stored.active;
  startService(serviceEnd, { ...partsIn(isConnected), ...parts }, onEnd);

  const ask = (op: string, payload: object) => {
    const id = crypto.randomUUID().replaceAll("-", "");
    const reply = new Promise<Reply>((resolve) => waiting.set(id, resolve));
    send({ id, op, payload });
    return reply;
  };
  const press = (action: object, generation = views.at(-1)?.generation) =>
    ask("window_action", { profileId: "buyer", generation, action });
  /** A real client of an agent, whose connection goes through the host. */
  const connect = async (client: "codex" | null = "codex") => {
    const [agentEnd, socket] = connectionPair();
    const connectionId = crypto.randomUUID().replaceAll("-", "");
    agents.set(connectionId, socket);
    const readAgent = createFrameReader();
    socket.onData((bytes) => {
      for (const message of readAgent(bytes)) void ask("agent_message", { connectionId, message });
    });
    socket.onClose(() => void ask("agent_closed", { connectionId }));
    await ask("agent_opened", { connectionId, client });
    return { agentEnd, connectionId };
  };
  const agent = async (client?: "codex" | null) => {
    const { agentEnd } = await connect(client);
    const connected = await connectIpc(agentEnd, profile);
    if (!connected.ok) throw new Error(connected.error.code);
    return connected.value;
  };
  await ask("start", { installationId });
  await settle();
  const count = (op: string) => asked.filter((one) => one.op === op).length;
  return { ask, press, connect, agent, views, asked, count, table, onCommit, onEnd, hostEnd };
}

afterEach(() => vi.useRealTimers());

describe("an agent", () => {
  it("opens the setup of the one window, as often as it asks", async () => {
    const host = await startHost();
    const [codex, unknown] = [await host.agent(), await host.agent(null)];
    for (const agent of [codex, codex, unknown])
      expect(await agent.call("setup_wallet", {})).toEqual(ok({ state: "unconfigured" }));
    expect(host.count("show_window")).toBe(3);
    expect(host.views.map((view) => view.setupAskedBy)).toEqual([
      null,
      null,
      { client: "codex" },
      { client: null },
    ]);
  });

  it("works also when the bytes come in pieces", async () => {
    const host = await startHost({}, {}, 7);
    const agent = await host.agent();
    expect(await agent.call("setup_wallet", {})).toEqual(ok({ state: "unconfigured" }));
  });

  it("gets no money without a wallet", async () => {
    const agent = await (await startHost()).agent();
    const absent = refuse("wallet_not_configured");
    expect(await agent.call("buy_forecast", { entry, maxPrice: "1" })).toEqual(absent);
    expect(await agent.call("open_forecast", { entry })).toEqual(absent);
    const status = { operationId: `op_${"0a".repeat(16)}` };
    expect(await agent.call("get_purchase_status", status)).toEqual(refuse("not_found"));
    expect(await agent.call("get_wallet", {})).toMatchObject({
      value: { state: "unconfigured", address: null, balance: null, canBuy: false },
    });
  });

  it("is refused with another installation or profile", async () => {
    const host = await startHost();
    for (const wrong of [
      { ...profile, installationId: "install-2" },
      { ...profile, profileId: "seller" },
    ]) {
      const { agentEnd } = await host.connect();
      expect(await connectIpc(agentEnd, wrong)).toEqual(refuse("unbound"));
    }
  });

  it("is sent away when it does not introduce itself", async () => {
    const host = await startHost();
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const { connectionId } = await host.connect();
    await vi.advanceTimersByTimeAsync(HELLO_TIMEOUT_MS);
    vi.useRealTimers();
    await settle();
    expect(host.asked.at(-1)).toMatchObject({ op: "agent_close", payload: { connectionId } });
  });

  it("sees the wallet, and that purchases are off", async () => {
    const host = await startHost({ credential_state: stored }, provider());
    const agent = await host.agent();
    expect(await agent.call("get_wallet", {})).toMatchObject({
      value: {
        state: "blocked",
        address: buyer,
        balance: "1000000",
        canBuy: false,
        checks: { address: true, policy: true, signature: false },
      },
    });
    expect(await agent.call("buy_forecast", { entry, maxPrice: "1" })).toEqual(
      refuse("isolation_unverified"),
    );
  });
});

describe("the window", () => {
  const staged = { ...profileKey, generation: 2 };

  it("leads from the files to a chosen address", async () => {
    const host = await startHost({ import_credentials: { staged } }, provider());
    const agent = await host.agent();
    expect(await host.press({ kind: "import" })).toMatchObject({ result: { state: "importing" } });
    await settle();
    expect(host.views.at(-1)).toMatchObject({
      state: "choosing_address",
      generation: 2,
      accounts: [{ address: buyer, name: "buyer" }],
    });
    // Drawn before the import, or not in the list.
    const choose = (address: string) => ({ kind: "choose_address", address });
    expect(await host.press(choose(buyer), 0)).toMatchObject({ error: { code: "unbound" } });
    expect(await host.press(choose(seller))).toMatchObject({ error: { code: "unbound" } });
    expect(host.count("commit_credentials")).toBe(0);

    const active = { profile: staged, address: buyer };
    host.table.credential_state = { active: null, staged };
    host.onCommit(() => (host.table.credential_state = { active, staged: null }));
    expect(await host.press(choose(buyer))).toMatchObject({
      result: { state: "verifying_policy" },
    });
    await settle();
    expect(host.views.at(-1)).toMatchObject({
      state: "blocked",
      address: buyer,
      accounts: [],
      problem: "isolation_unverified",
      balance: "1000000",
    });
    // The agent was let in for another wallet.
    expect(await agent.call("get_wallet", {})).toEqual(refuse("unbound"));
    expect(await (await host.agent()).call("setup_wallet", {})).toEqual(ok({ state: "blocked" }));
  });

  it.each([
    ["storage_unavailable", "storage_unavailable"],
    ["cancelled", null],
  ])("goes back after %s", async (code, problem) => {
    const host = await startHost({ import_credentials: code });
    await host.press({ kind: "import" });
    await settle();
    expect(host.views.at(-1)).toMatchObject({ state: "unconfigured", problem });
  });

  it("does not take a store that is closed for an empty one", async () => {
    const host = await startHost(
      { credential_state: "wallet_locked" },
      { ...partsIn(true), ...provider() },
    );
    expect(host.views.at(-1)).toMatchObject({ state: "blocked", problem: "wallet_locked" });
    const agent = await host.agent();
    expect(await agent.call("setup_wallet", {})).toEqual(ok({ state: "blocked" }));
    expect(await agent.call("get_wallet", {})).toMatchObject({
      value: { state: "blocked", address: buyer, canBuy: false },
    });
    expect(await agent.call("open_forecast", { entry })).toEqual(refuse("wallet_locked"));
    host.table.credential_state = stored;
    await host.press({ kind: "reconnect" });
    await settle();
    expect(host.views.at(-1)).toMatchObject({ address: buyer, problem: "isolation_unverified" });
  });

  it("says when not everything is deleted", async () => {
    const host = await startHost(
      { credential_state: stored, erase_credentials: "delete_pending" },
      provider(),
    );
    const agent = await host.agent();
    await host.press({ kind: "delete" });
    await settle();
    expect(host.views.at(-1)?.state).toBe("delete_pending");
    expect(await agent.call("setup_wallet", {})).toEqual(refuse("unbound"));

    host.table.erase_credentials = {};
    host.table.credential_state = { active: null, staged: null };
    await host.press({ kind: "delete" });
    await settle();
    expect(host.views.at(-1)).toMatchObject({ state: "unconfigured", address: null });
  });

  it("ignores an answer about a former wallet", async () => {
    let answer:
      | ((accounts: Awaited<ReturnType<WalletProvider["listAccounts"]>>) => void)
      | undefined;
    const listAccounts = () =>
      new Promise<Awaited<ReturnType<WalletProvider["listAccounts"]>>>((resolve) => {
        answer = resolve;
      });
    const host = await startHost(
      { credential_state: { active: null, staged } },
      provider({ listAccounts }),
    );
    host.table.credential_state = { active: null, staged: null };
    await host.ask("invalidate", { profileId: "buyer", reason: "locked" });
    await settle();
    answer?.(ok([{ address: buyer, name: "late" }]));
    await settle();
    expect(host.views.at(-1)).toMatchObject({ state: "unconfigured", accounts: [] });
  });
});

describe("a balance that is read slowly", () => {
  /** While `slow` is set, the balance waits for `answer`. */
  async function startSlow() {
    let answer: (money: Result<bigint>) => void = () => {};
    const control = { slow: false, answer: () => answer(ok(111n)) };
    const usdcBalance: WalletProvider["usdcBalance"] = (_, __, signal) =>
      new Promise((resolve) => {
        if (!control.slow) return resolve(ok(111n));
        answer = resolve;
        signal.addEventListener("abort", () => resolve(refuse("cancelled")));
      });
    const host = await startHost({ credential_state: stored }, provider({ usdcBalance }));
    return { host, control };
  }

  it("is not shown for a wallet that was switched off meanwhile", async () => {
    const { host, control } = await startSlow();
    const old = await host.agent();
    control.slow = true;
    const late = old.call("get_wallet", {});
    await settle();
    await host.press({ kind: "disconnect" });
    await settle();
    const fresh = await host.agent();
    control.answer();
    expect(await late).toEqual(refuse("unbound"));
    expect(await fresh.call("get_wallet", {})).toMatchObject({
      value: { state: "disabled", balance: null },
    });
    expect(host.views.at(-1)).toMatchObject({ state: "disabled", balance: null });
  });

  it("stays on the page when an agent cancels", async () => {
    const { host, control } = await startSlow();
    const agent = await host.agent();
    control.slow = true;
    const controller = new AbortController();
    const answer = agent.call("get_wallet", {}, controller.signal);
    await settle();
    controller.abort();
    await answer;
    expect(host.views.at(-1)).toMatchObject({ address: buyer, balance: "111" });
  });
});

it("does not look like no wallet while the host is asked", async () => {
  const host = await startHost({ credential_state: "never" });
  const agent = await host.agent();
  expect(await agent.call("get_wallet", {})).toEqual(refuse("storage_unavailable"));
  expect(host.views.at(-1)?.state).toBe("blocked");
});

it("says which part a deletion has left", async () => {
  const host = await startHost(
    { credential_state: stored, erase_credentials: "delete_pending" },
    provider(),
  );
  await host.press({ kind: "delete" });
  await settle();
  expect(host.views.at(-1)).toMatchObject({ state: "delete_pending", remaining: "credentials" });
  host.table.erase_credentials = {};
  host.table.credential_state = { active: null, staged: null };
  host.table.remove_bindings = "delete_pending";
  await host.press({ kind: "delete" });
  await settle();
  expect(host.views.at(-1)).toMatchObject({ state: "delete_pending", remaining: "client_entry" });
  host.table.remove_bindings = {};
  host.table.credential_state = { active: null, staged: null };
  await host.press({ kind: "delete" });
  await settle();
  expect(host.views.at(-1)).toMatchObject({ state: "unconfigured", remaining: null });
});

it("finishes a deletion after a restart, when the store names no keys any more", async () => {
  const host = await startHost(
    { credential_state: "delete_pending" },
    { ...partsIn(true), ...provider() },
  );
  expect(host.views.at(-1)).toMatchObject({ state: "delete_pending", problem: "delete_pending" });
  host.table.credential_state = { active: null, staged: null };
  expect(await host.press({ kind: "delete" })).toMatchObject({ ok: true });
  await settle();
  expect(host.count("erase_credentials")).toBe(1);
  expect(host.views.at(-1)).toMatchObject({ state: "unconfigured", problem: null });
});

describe("damaged keys", () => {
  const damaged = { ...stored, isDamaged: true };

  it("close everything for agents and are not used", async () => {
    const usdcBalance = vi.fn<WalletProvider["usdcBalance"]>(async () => ok(1n));
    const host = await startHost({ credential_state: damaged }, provider({ usdcBalance }));
    expect(host.views.at(-1)).toMatchObject({ state: "blocked", areKeysDamaged: true });
    const agent = await host.agent();
    expect(await agent.call("get_wallet", {})).toMatchObject({
      value: { state: "blocked", balance: null, canBuy: false },
    });
    expect(await agent.call("buy_forecast", { entry, maxPrice: "1" })).toEqual(
      refuse("storage_unavailable"),
    );
    expect(usdcBalance).not.toHaveBeenCalled();
  });

  it("are replaced by a new import, and stay when the owner cancels it", async () => {
    const staged = { ...profileKey, generation: 2 };
    const host = await startHost(
      { credential_state: damaged, import_credentials: "cancelled" },
      provider(),
    );
    await host.press({ kind: "import" });
    await settle();
    expect(host.views.at(-1)).toMatchObject({ state: "blocked", areKeysDamaged: true });
    host.table.import_credentials = { staged };
    const active = { profile: staged, address: buyer };
    host.onCommit(() => (host.table.credential_state = { active, staged: null }));
    await host.press({ kind: "import" });
    await settle();
    await host.press({ kind: "choose_address", address: buyer });
    await settle();
    expect(host.views.at(-1)).toMatchObject({ address: buyer, areKeysDamaged: false });
  });

  it("are deleted by their own generation", async () => {
    const host = await startHost({ credential_state: damaged }, provider());
    host.table.credential_state = { active: null, staged: null };
    await host.press({ kind: "delete" });
    await settle();
    const erased = host.asked.find(({ op }) => op === "erase_credentials");
    expect(erased?.payload).toEqual({ profile: profileKey });
    expect(host.views.at(-1)).toMatchObject({ state: "unconfigured", areKeysDamaged: false });
  });
});

describe("keys of an earlier import that could not be deleted", () => {
  const second = { ...profileKey, generation: 2 };
  const replaced = { active: { profile: second, address: buyer }, staged: null };

  it("are reported right after the import, and until a retry has deleted them", async () => {
    const host = await startHost(
      { credential_state: { ...stored, isDamaged: true }, import_credentials: { staged: second } },
      provider(),
    );
    await host.press({ kind: "import" });
    await settle();
    host.table.credential_state = { ...replaced, hasLeftovers: true };
    await host.press({ kind: "choose_address", address: buyer });
    await settle();
    // The new keys are in use all the same.
    expect(host.views.at(-1)).toMatchObject({
      generation: 2,
      address: buyer,
      checks: { address: true, policy: true },
      areKeysDamaged: false,
      hasOldKeys: true,
    });

    await host.press({ kind: "reconnect" });
    await settle();
    expect(host.views.at(-1)).toMatchObject({ hasOldKeys: true });
    host.table.credential_state = replaced;
    await host.press({ kind: "reconnect" });
    await settle();
    expect(host.views.at(-1)).toMatchObject({ generation: 2, address: buyer, hasOldKeys: false });
    expect(host.count("erase_credentials")).toBe(0);
  });
});

describe("a disconnect", () => {
  it("is still there after a restart, and is undone only with the address", async () => {
    const folder = newFolder();
    const before = await startHost(
      { credential_state: stored },
      { ...partsIn(true, folder), ...provider() },
    );
    expect(before.views.at(-1)).toMatchObject({ address: buyer, unresolved: [] });
    expect(await before.press({ kind: "disconnect" })).toMatchObject({
      result: { state: "disabled" },
    });
    await settle();
    await before.ask("stop", {});
    await settle();

    const after = await startHost(
      { credential_state: stored },
      { ...partsIn(false, folder), ...provider() },
    );
    expect(after.views.at(-1)?.state).toBe("disabled");
    expect(await (await after.agent()).call("buy_forecast", { entry, maxPrice: "1" })).toEqual(
      refuse("wallet_disabled"),
    );
    await after.press({ kind: "reconnect" });
    await settle();
    expect(after.views.at(-1)).toMatchObject({ state: "choosing_address" });
    await after.press({ kind: "choose_address", address: buyer });
    await settle();
    // As far as it goes without a proof of the isolation.
    expect(after.views.at(-1)).toMatchObject({
      state: "blocked",
      problem: "isolation_unverified",
    });
  });

  it("is preceded by the payments that it does not cancel", async () => {
    const folder = newFolder();
    const parts = partsIn(true, folder);
    const journal = open(join(folder, "journal.sqlite"));
    await advanceTo(journal, "submitted");
    journal.close();
    const host = await startHost({ credential_state: stored }, { ...parts, ...provider() });
    expect(host.views[0]?.unresolved).toEqual([
      { entry: formatReference(paidEntry), state: "pending_verification", price: "1000000" },
    ]);
  });

  it("says when the payments cannot be read", async () => {
    const folder = newFolder();
    const parts = partsIn(true, folder);
    rmSync(join(folder, "journal.sqlite"));
    const host = await startHost({ credential_state: stored }, { ...parts, ...provider() });
    expect(host.views.at(-1)).toMatchObject({
      state: "blocked",
      problem: "storage_unavailable",
      unresolved: null,
    });
  });
});

it("tells the window when a payment is sent and when it is settled", async () => {
  const file = open(join(newFolder(), "journal.sqlite"));
  onTestFinished(file.close);
  const changed = vi.fn();
  const journal = watchJournal(file, changed);
  await advanceTo(journal, "awaiting_consent");
  expect(changed).not.toHaveBeenCalled();
  const { operationId } = (await reserve(journal)).operation;
  await journal.advance(operationId, "awaiting_consent", "submitted");
  expect(changed).toHaveBeenCalledTimes(1);
  await journal.settle(operationId, paid);
  expect(changed).toHaveBeenCalledTimes(2);
});

it("does not use keys that are being deleted", async () => {
  const usdcBalance = vi.fn<WalletProvider["usdcBalance"]>(async () => ok(1n));
  const host = await startHost(
    { credential_state: stored, erase_credentials: "delete_pending" },
    provider({ usdcBalance }),
  );
  await host.press({ kind: "delete" });
  await settle();
  usdcBalance.mockClear();
  expect(await (await host.agent()).call("get_wallet", {})).toMatchObject({
    value: { state: "delete_pending", balance: null },
  });
  expect(usdcBalance).not.toHaveBeenCalled();
});

it("keeps the reason when the owner closes the file picker", async () => {
  const host = await startHost({
    credential_state: "wallet_locked",
    import_credentials: "cancelled",
  });
  await host.press({ kind: "import" });
  await settle();
  expect(host.views.at(-1)).toMatchObject({ state: "blocked", problem: "wallet_locked" });
});

it("does not call an address verified that the project does not have", async () => {
  const host = await startHost(
    { credential_state: stored },
    provider({ getAccount: async () => refuse("not_found") }),
  );
  expect(host.views.at(-1)).toMatchObject({
    problem: "not_found",
    checks: { address: false, policy: false },
  });
});

it("purchases resume before the first agent and close at the end", async () => {
  const steps: string[] = [];
  const host = await startHost(
    {},
    {
      wallet: (context) => ({
        ...partsIn(false).wallet(context),
        resume: async () => void steps.push("resume"),
        disconnected: () => void steps.push("disconnected"),
        close: () => void steps.push("close"),
      }),
    },
  );
  expect(steps).toEqual(["resume"]);
  (await host.connect()).agentEnd.close();
  await settle();
  await host.ask("invalidate", { profileId: "buyer", reason: "locked" });
  await host.ask("stop", {});
  await settle();
  expect(steps).toEqual(["resume", "disconnected", "close"]);
  expect(host.onEnd).toHaveBeenCalledOnce();
});

it("ends without its host", async () => {
  const host = await startHost();
  host.hostEnd.close();
  await settle();
  expect(host.onEnd).toHaveBeenCalledOnce();
});

it("an unexpected error says nothing", async () => {
  const failing = provider({
    usdcBalance: async () => {
      throw new Error(marker.keySecret);
    },
  });
  const host = await startHost({ credential_state: stored }, failing);
  expect(host.views.at(-1)).toMatchObject({ state: "blocked", problem: "internal" });
  expect(JSON.stringify(host.asked)).not.toContain("MARKER");
});
