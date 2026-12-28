import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { openForecastMessage } from "@youknow/shared";
import { verifyMessage } from "viem";
import { describe, expect, it, vi } from "vitest";
import { ok, refuse, type Result, toolContracts } from "#/contracts/public";
import type { MarketService, PolicyScope, PurchaseSnapshot } from "#/contracts/service";
import { createServiceLink } from "#/ipc/transport";
import { createServer } from "#/server/create-server";
import { createOpenForecast } from "#/wallet/service/open-forecast";
import { serveAgent } from "#/wallet/service/serve-agent";
import { buyer, caller, setup, signWith, stranger } from "../approval/setup";
import { connectionPair } from "../support/connection";
import * as fakes from "../support/fakes";
import { sceneOf } from "./vectors";

const base = sceneOf();
const input = { entry: fakes.entry };
const never = new AbortController().signal;
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** The whole way with the real coordinator and checks. The owner, the signer, the market and the chain are stand-ins. */
function scene() {
  const parts = setup();
  const { world } = parts;
  world.chain = { ...base.question.chain, buyer };
  const sent: Parameters<MarketService["openForecast"]>[0][] = [];
  const market = {
    challengeForecast: vi.fn<MarketService["challengeForecast"]>(async ({ entry }) => {
      const expiresAt = world.chain.head.time + 240n;
      const request = { chainId: entry.chainId, market: entry.market, entryId: entry.id, buyer };
      const message = openForecastMessage({ ...request, expiresAt: Number(expiresAt) });
      return ok({ state: "sign", challenge: { message, expiresAt } });
    }),
    openForecast: vi.fn<MarketService["openForecast"]>(async (request) => {
      sent.push(request);
      return ok(base.answer);
    }),
  };
  const purchaseSnapshot = vi.fn(async (): Promise<Result<PurchaseSnapshot>> => ok(world.chain));
  const resolvePolicy = vi.fn(async (): Promise<Result<PolicyScope>> => ok(world.scope));
  /** The test ends the pauses itself. */
  const pauses: { milliseconds: number; end: () => void }[] = [];
  const open = createOpenForecast({
    market,
    chain: { purchaseSnapshot },
    policies: { resolve: resolvePolicy },
    coordinator: parts.coordinator,
    currentProfile: () => (world.isLocked ? refuse("wallet_locked") : ok(world.profile)),
    sleep: (milliseconds, signal) =>
      new Promise<void>((resolve, reject) => {
        pauses.push({ milliseconds, end: resolve });
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }),
  });
  const endPause = async (milliseconds: number) => {
    await vi.waitFor(() =>
      expect(pauses.some((pause) => pause.milliseconds === milliseconds)).toBe(true),
    );
    const index = pauses.findIndex((pause) => pause.milliseconds === milliseconds);
    pauses.splice(index, 1)[0]?.end();
    await settle();
  };
  return { ...parts, market, sent, purchaseSnapshot, resolvePolicy, open, endPause };
}

const opened = {
  ok: true,
  value: {
    state: "open",
    entry: fakes.entry,
    round: fakes.round.replace(/3$/, "1"),
    seller: `0x${"11".repeat(20)}`,
    forecast: [
      { asset: "ETH", probability: 6200, isUnsure: false },
      { asset: "SOL", probability: 4500, isUnsure: true },
    ],
  },
};

it("opens a forecast with one consent and one signature, and pays nothing", async () => {
  const { open, host, sent } = scene();
  const result = await open(caller, input, never);
  expect(result).toEqual(opened);
  if (result.ok) expect(toolContracts.open_forecast.output.parse(result.value)).toBeTruthy();

  expect(host.asked.map(({ action }) => action.kind)).toEqual(["open"]);
  expect(host.signed.map(({ action }) => action.kind)).toEqual(["open"]);
  expect(sent).toHaveLength(1);
  const [request] = sent;
  if (!request) throw new Error("Nothing was sent");
  expect(Object.keys(request).toSorted()).toEqual(["buyer", "entry", "expiresAt", "signature"]);
  const { signature, expiresAt, entry } = request;
  const text = { chainId: entry.chainId, market: entry.market, entryId: entry.id, buyer };
  const message = openForecastMessage({ ...text, expiresAt: Number(expiresAt) });
  expect(await verifyMessage({ address: buyer, message, signature })).toBe(true);

  const shown = JSON.stringify(result);
  expect(shown).not.toContain(signature.slice(2));
  expect(shown).not.toContain(base.answer.salt.slice(2));
});

describe("without a signature", () => {
  it("waits for the round and asks neither the market nor the owner", async () => {
    const { world, open, host, market } = scene();
    const { head, round } = world.chain;
    world.chain = { ...world.chain, round: { ...round, start: head.time + 60n } };
    expect(await open(caller, input, never)).toEqual(
      ok({
        state: "wait",
        entry: fakes.entry,
        opensAt: Number(head.time) + 60,
        retryAfterSeconds: 60,
      }),
    );
    expect(host.events).toEqual([]);
    expect(market.challengeForecast).not.toHaveBeenCalled();
  });

  type Scene = ReturnType<typeof scene>;
  it.each<[string, string, (parts: Scene) => void]>([
    [
      "not_bought",
      "an entry that was not bought",
      ({ world }) => {
        world.chain = { ...world.chain, hasBought: false };
      },
    ],
    [
      "wallet_locked",
      "a locked wallet",
      ({ world }) => {
        world.isLocked = true;
      },
    ],
    [
      "wallet_disabled",
      "a disconnected wallet",
      ({ world }) => {
        world.profile = { ...world.profile, state: "disabled" };
      },
    ],
    [
      "unbound",
      "a newer profile",
      ({ world }) => {
        world.profile = { ...world.profile, key: { ...world.profile.key, generation: 2 } };
      },
    ],
    [
      "policy_denied",
      "a policy that opens nothing",
      ({ world }) => {
        world.scope = { ...world.scope, openings: { markets: [] } };
      },
    ],
    [
      "isolation_unverified",
      "a blocked wallet",
      ({ world }) => {
        world.profile = { ...world.profile, state: "blocked" };
      },
    ],
    [
      "policy_unverified",
      "a policy that cannot be read",
      ({ resolvePolicy }) => {
        resolvePolicy.mockResolvedValue(refuse("policy_unverified"));
      },
    ],
    [
      "chain_unavailable",
      "a silent node",
      ({ purchaseSnapshot }) => {
        purchaseSnapshot.mockResolvedValue(refuse("chain_unavailable"));
      },
    ],
    [
      "chain_unavailable",
      "a market that has not seen the start",
      ({ market }) => {
        market.challengeForecast.mockResolvedValue(ok({ state: "wait", retryAfterSeconds: 2 }));
      },
    ],
    [
      "order_mismatch",
      "another text to sign",
      ({ market }) => {
        const challenge = { message: "sign this", expiresAt: 1_800_000_240n };
        market.challengeForecast.mockResolvedValue(ok({ state: "sign", challenge }));
      },
    ],
  ])("refuses with %s: %s", async (code, _, change) => {
    const parts = scene();
    change(parts);
    expect(await parts.open(caller, input, never)).toMatchObject({ ok: false, error: { code } });
    expect(parts.host.events).toEqual([]);
    expect(parts.sent).toEqual([]);
  });

  it("does nothing for a call that was cancelled before it came", async () => {
    const { open, purchaseSnapshot } = scene();
    expect(await open(caller, input, AbortSignal.abort())).toEqual(refuse("cancelled"));
    expect(purchaseSnapshot).not.toHaveBeenCalled();
  });

  it("does not name a start of the round that it has not read yet", async () => {
    const { open, purchaseSnapshot, endPause } = scene();
    purchaseSnapshot.mockReturnValue(new Promise(() => {}));
    const answer = open(caller, input, never);
    await endPause(15_000);
    expect(await answer).toEqual(refuse("chain_unavailable", 5));
  });

  it("does not wait for a block when the message has ended already", async () => {
    const { world, open, market, purchaseSnapshot } = scene();
    const challenge = { message: "too old", expiresAt: world.chain.head.time };
    market.challengeForecast.mockResolvedValue(ok({ state: "sign", challenge }));
    expect(await open(caller, input, never)).toEqual(refuse("market_unavailable"));
    expect(purchaseSnapshot).toHaveBeenCalledTimes(2);
  });

  it("reads a newer block when the message seems too long", async () => {
    const { world, open, endPause, purchaseSnapshot } = scene();
    const older = { ...world.chain, head: { ...world.chain.head, time: 1_799_999_998n } };
    purchaseSnapshot.mockResolvedValueOnce(ok(world.chain)).mockResolvedValueOnce(ok(older));
    const answer = open(caller, input, never);
    await endPause(2_000);
    expect(await answer).toEqual(opened);
  });

  it("gives up on a node that stays behind", async () => {
    const { world, open, endPause, purchaseSnapshot, host } = scene();
    const older = { ...world.chain, head: { ...world.chain.head, time: 1_799_999_998n } };
    purchaseSnapshot.mockResolvedValueOnce(ok(world.chain)).mockResolvedValue(ok(older));
    const answer = open(caller, input, never);
    await endPause(2_000);
    await endPause(2_000);
    expect(await answer).toEqual(refuse("market_unavailable"));
    expect(purchaseSnapshot).toHaveBeenCalledTimes(4);
    expect(host.events).toEqual([]);
  });
});

describe("the owner", () => {
  it("can decline, and nothing is sent", async () => {
    const { open, host, sent } = scene();
    host.decide = async () => refuse("consent_declined");
    expect(await open(caller, input, never)).toEqual(refuse("consent_declined"));
    expect(sent).toEqual([]);
  });

  it("can answer too late, and nothing is signed", async () => {
    const { open, host, timeouts, sent } = scene();
    host.decide = () => new Promise(() => {});
    const answer = open(caller, input, never);
    await vi.waitFor(() => expect(host.asked).toHaveLength(1));
    for (const { fire } of timeouts) fire();
    expect(await answer).toEqual(refuse("consent_expired"));
    expect(host.signed).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("can take longer than one call: later calls join the same window", async () => {
    const { world, open, host, endPause } = scene();
    let agree = () => {};
    host.decide = () =>
      new Promise((resolve) => {
        agree = () => resolve(ok(undefined));
      });
    const wait = ok({
      state: "wait",
      entry: fakes.entry,
      opensAt: Number(world.chain.round.start),
      retryAfterSeconds: 5,
    });
    const first = open(caller, input, never);
    await vi.waitFor(() => expect(host.asked).toHaveLength(1));
    await endPause(15_000);
    expect(await first).toEqual(wait);
    if (wait.ok) expect(toolContracts.open_forecast.output.parse(wait.value)).toEqual(wait.value);

    const second = open(caller, input, never);
    await endPause(15_000);
    expect(await second).toEqual(wait);

    agree();
    expect(await open(caller, input, never)).toEqual(opened);
    expect(host.asked).toHaveLength(1);

    // Given once. The next call needs a new consent.
    const again = open(caller, input, never);
    await vi.waitFor(() => expect(host.asked).toHaveLength(2));
    agree();
    expect(await again).toEqual(opened);
  });

  it("agrees for one connection, not for another one of the same profile", async () => {
    const { open, host } = scene();
    host.decide = () => new Promise(() => {});
    void open(caller, input, never);
    void open({ ...caller, connectionId: "connection-2" }, input, never);
    await vi.waitFor(() => expect(host.asked).toHaveLength(2));
  });

  it("agrees for one generation of the profile, not for the next one", async () => {
    const { world, open, host } = scene();
    host.decide = () => new Promise(() => {});
    void open(caller, input, never);
    await vi.waitFor(() => expect(host.asked).toHaveLength(1));
    const key = { ...caller.profile, generation: caller.profile.generation + 1 };
    world.profile = { ...world.profile, key };
    world.scope = { ...world.scope, profile: key };
    void open({ ...caller, profile: key }, input, never);
    await vi.waitFor(() => expect(host.asked).toHaveLength(2));
  });

  it("can disconnect the wallet while the answer waits for the agent", async () => {
    const { world, open, host, market, endPause, sent } = scene();
    let agree = () => {};
    host.decide = () =>
      new Promise((resolve) => {
        agree = () => resolve(ok(undefined));
      });
    const first = open(caller, input, never);
    await vi.waitFor(() => expect(host.asked).toHaveLength(1));
    await endPause(15_000);
    await first;
    agree();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await settle();
    world.profile = { ...world.profile, state: "disabled" };
    expect(await open(caller, input, never)).toEqual(refuse("wallet_disabled"));
    expect(market.openForecast).toHaveBeenCalledTimes(1);
  });
});

it("stops the window when the agent cancels", async () => {
  const { open, host, sent } = scene();
  host.decide = () => new Promise(() => {});
  const controller = new AbortController();
  const answer = open(caller, input, controller.signal);
  await vi.waitFor(() => expect(host.asked).toHaveLength(1));
  controller.abort();
  expect(await answer).toEqual(refuse("cancelled"));
  await vi.waitFor(() => expect(host.cancelled).toHaveLength(1));
  expect(sent).toEqual([]);
});

it("keeps the window while another call still waits for it", async () => {
  const { open, host } = scene();
  let agree = () => {};
  host.decide = () =>
    new Promise((resolve) => {
      agree = () => resolve(ok(undefined));
    });
  const controller = new AbortController();
  const first = open(caller, input, controller.signal);
  const second = open(caller, input, never);
  await vi.waitFor(() => expect(host.asked).toHaveLength(1));
  controller.abort();
  expect(await first).toEqual(refuse("cancelled"));
  await settle();
  expect(host.cancelled).toEqual([]);
  agree();
  expect(await second).toEqual(opened);
  expect(host.asked).toHaveLength(1);
});

it("forgets an answer that nobody has fetched for five minutes", async () => {
  const { open, host, endPause, sent } = scene();
  const timers: { run: () => void; milliseconds: number | undefined }[] = [];
  const timer = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    run: () => void,
    milliseconds?: number,
  ) => {
    timers.push({ run, milliseconds });
    return { unref: () => {} };
  }) as unknown as typeof setTimeout);
  try {
    let agree = () => {};
    let asked = () => {};
    const hasAsked = new Promise<void>((resolve) => {
      asked = resolve;
    });
    host.decide = () => {
      asked();
      return new Promise((resolve) => {
        agree = () => resolve(ok(undefined));
      });
    };
    const first = open(caller, input, never);
    await hasAsked;
    await endPause(15_000);
    await first;
    agree();
    for (let turn = 0; turn < 50 && !timers.some((t) => t.milliseconds === 300_000); turn += 1)
      await settle();
    expect(sent).toHaveLength(1);
    const forget = timers.find(({ milliseconds }) => milliseconds === 300_000);
    expect(forget).toBeDefined();
    forget?.run();
  } finally {
    timer.mockRestore();
  }
  void open(caller, input, never);
  await vi.waitFor(() => expect(host.asked).toHaveLength(2));
});

describe("a node that fails after the owner has agreed", () => {
  const failAfter = (parts: ReturnType<typeof scene>, failures: number) =>
    parts.market.openForecast.mockImplementationOnce(async () => {
      for (let count = 0; count < failures; count += 1)
        parts.purchaseSnapshot.mockResolvedValueOnce(refuse("chain_unavailable"));
      return ok(base.answer);
    });

  it("is asked again without a new consent", async () => {
    const parts = scene();
    failAfter(parts, 2);
    const answer = parts.open(caller, input, never);
    await parts.endPause(2_000);
    await parts.endPause(2_000);
    expect(await answer).toEqual(opened);
    expect(parts.host.asked).toHaveLength(1);
  });

  it("is given up after three reads", async () => {
    const parts = scene();
    failAfter(parts, 3);
    const answer = parts.open(caller, input, never);
    await parts.endPause(2_000);
    await parts.endPause(2_000);
    expect(await answer).toEqual(refuse("chain_unavailable"));
  });
});

it("sends nothing when another key has signed", async () => {
  const { open, host, sent } = scene();
  host.signer = signWith(stranger);
  expect(await open(caller, input, never)).toEqual(refuse("provider_unavailable"));
  expect(sent).toEqual([]);
});

it("shows nothing of a forecast that does not match its proof", async () => {
  const { open, market } = scene();
  market.openForecast.mockResolvedValue(ok({ ...base.answer, probs: [6300, 4500] }));
  expect(await open(caller, input, never)).toEqual(refuse("forecast_mismatch"));
});

it("proves the forecast with the chain as it is after the answer", async () => {
  const { world, open, market } = scene();
  market.openForecast.mockImplementationOnce(async () => {
    world.chain = { ...world.chain, hasBought: false };
    return ok(base.answer);
  });
  expect(await open(caller, input, never)).toEqual(refuse("not_bought"));
});

it("keeps the text of an unexpected error inside", async () => {
  const { open, market } = scene();
  market.openForecast.mockRejectedValue(new Error("holds a signature"));
  expect(await open(caller, input, never)).toEqual(refuse("internal"));
});

it("works from the MCP client of an agent through the local channel", async () => {
  const { open, sent } = scene();
  const { installationId, profileId } = fakes.profileKey;
  const link = createServiceLink({ installationId, profileId }, async () => {
    const [agentEnd, serviceEnd] = connectionPair();
    const service = fakes.fakeWalletService({ open_forecast: open });
    serveAgent(serviceEnd, { bind: fakes.fakeBind(), service });
    return agentEnd;
  });
  // This test reads nothing from the public part of the market.
  const server = createServer({} as Parameters<typeof createServer>[0], link);
  const client = new Client({ name: "test", version: "1" });
  const [clientEnd, serverEnd] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverEnd), client.connect(clientEnd)]);

  const answer = await client.callTool({ name: "open_forecast", arguments: input });
  expect(answer.structuredContent).toEqual(opened.value);
  expect(answer.content).toEqual([{ type: "text", text: JSON.stringify(opened.value) }]);
  expect(JSON.stringify(answer)).not.toContain(sent[0]?.signature.slice(2));

  const forged = await client.callTool({
    name: "open_forecast",
    arguments: { ...input, signature: "0x51" },
  });
  expect(forged.isError).toBe(true);
  expect(sent).toHaveLength(1);
  await client.close();
  link.close();
});
