import { describe, expect, it } from "vitest";
import { ok, refuse } from "#/contracts/public";
import type { WalletService } from "#/contracts/service";
import {
  type Connection,
  connectIpc,
  createFrameReader,
  encodeFrame,
  type IpcClient,
  parseResponse,
} from "#/ipc";
import { connectionPair } from "../support/connection";
import { entry, fakeGuard, fakeWalletService, marker, profileKey } from "../support/fakes";
import { serveReference } from "../support/reference-service";

const peer = { processId: 100, userId: "501", executable: "/opt/youknow/agent" };
const { installationId, profileId } = profileKey;

function serve(
  service: Partial<WalletService> = {},
  processId = peer.processId,
  chunkBytes?: number,
): Connection {
  const [agentEnd, serviceEnd] = connectionPair(chunkBytes);
  serveReference(serviceEnd, {
    peer: { ...peer, processId },
    guard: fakeGuard(),
    service: fakeWalletService(service),
  });
  return agentEnd;
}

async function connect(connection: Connection, timeoutMs?: number): Promise<IpcClient> {
  const client = await connectIpc(connection, { installationId, profileId }, timeoutMs);
  if (!client.ok) throw new Error(client.error.code);
  return client.value;
}

/** Speaks to the service without our client, as a hostile process would. */
function speak(connection: Connection) {
  const answers: Record<string, unknown>[] = [];
  let isClosed = false;
  const read = createFrameReader();
  connection.onData((bytes) => answers.push(...(read(bytes) as Record<string, unknown>[])));
  connection.onClose(() => {
    isClosed = true;
  });
  return {
    answers,
    isClosed: () => isClosed,
    send: async (message: unknown) => {
      connection.send(encodeFrame(message));
      await new Promise((resolve) => setImmediate(resolve));
      return answers.at(-1);
    },
  };
}

const id = (digit: string) => digit.repeat(32);
const hello = { v: 1, id: id("1"), op: "hello", payload: { installationId, profileId } };

async function greet({ send }: ReturnType<typeof speak>): Promise<string> {
  const answer = parseResponse("hello", await send(hello));
  if (!answer?.ok) throw new Error("The service refused the hello");
  return answer.result.session;
}

describe("a synthetic wallet, without Coinbase, credentials or money", () => {
  it("answers all wallet tools, also when the bytes arrive one by one", async () => {
    const client = await connect(serve({}, 100, 1));
    expect(await client.call("setup_wallet", {})).toEqual(ok({ state: "unconfigured" }));
    expect(await client.call("get_wallet", {})).toMatchObject({
      ok: true,
      value: { canBuy: true },
    });
    const bought = await client.call("buy_forecast", { entry, maxPrice: "50000" });
    if (!bought.ok) throw new Error(bought.error.code);
    const { operationId } = bought.value;
    expect(await client.call("get_purchase_status", { operationId })).toMatchObject({
      ok: true,
      value: { entry },
    });
    expect(await client.call("open_forecast", { entry })).toMatchObject({
      ok: true,
      value: { state: "wait" },
    });
  });

  it("gives a refusal as a value", async () => {
    const client = await connect(serve({ buy_forecast: async () => refuse("policy_denied") }));
    expect(await client.call("buy_forecast", { entry, maxPrice: "50000" })).toEqual(
      refuse("policy_denied"),
    );
  });

  it("refuses wrong arguments before they leave the agent", async () => {
    const client = await connect(serve());
    expect(await client.call("buy_forecast", { entry, maxPrice: "0" })).toEqual(
      refuse("invalid_request"),
    );
  });
});

describe("the service refuses", () => {
  it("another version, and closes the connection", async () => {
    const other = speak(serve());
    expect(await other.send({ ...hello, v: 2 })).toEqual({
      v: 1,
      id: hello.id,
      op: "hello",
      ok: false,
      error: { code: "unsupported_version" },
    });
    expect(other.isClosed()).toBe(true);
  });

  it("another process, although it knows the installation and the profile", async () => {
    const client = await connectIpc(serve({}, 666), { installationId, profileId });
    expect(client).toEqual(refuse("unbound"));
  });

  it("another profile", async () => {
    expect(await connectIpc(serve(), { installationId, profileId: "seller" })).toEqual(
      refuse("unbound"),
    );
  });

  it("a request without a hello, and one with the session of another connection", async () => {
    const first = speak(serve());
    const session = await greet(first);
    const second = speak(serve());
    const request = { v: 1, id: id("2"), op: "get_wallet", session, payload: {} };
    expect(await second.send(request)).toMatchObject({ ok: false, error: { code: "unbound" } });
    await second.send({ ...hello, id: id("3") });
    expect(await second.send({ ...request, id: id("4") })).toMatchObject({
      ok: false,
      error: { code: "unbound" },
    });
    expect(await first.send(request)).toMatchObject({ ok: true });
  });

  it("a repeated request id, and closes the connection", async () => {
    let purchases = 0;
    const other = speak(
      serve({
        buy_forecast: async () => {
          purchases += 1;
          return ok({ operationId: `op_${id("a")}`, state: "reserved" });
        },
      }),
    );
    const session = await greet(other);
    const request = {
      v: 1,
      id: id("2"),
      op: "buy_forecast",
      session,
      payload: { entry, maxPrice: "50000" },
    };
    await other.send(request);
    await other.send(request);
    expect(purchases).toBe(1);
    expect(other.isClosed()).toBe(true);
  });

  it("an unknown operation and an extra field", async () => {
    const other = speak(serve());
    const session = await greet(other);
    const request = { v: 1, id: id("2"), op: "export_key", session, payload: {} };
    expect(await other.send(request)).toMatchObject({
      ok: false,
      error: { code: "invalid_request" },
    });
    expect(
      await other.send({
        ...request,
        id: id("3"),
        op: "setup_wallet",
        payload: { approval: true },
      }),
    ).toMatchObject({ ok: false, error: { code: "invalid_request" } });
  });
});

describe("secrets stay in the service", () => {
  it("when a result has one", async () => {
    const connection = serve({
      setup_wallet: async () =>
        ok({ state: "ready", walletSecret: marker.walletSecret } as { state: "ready" }),
    });
    const other = speak(connection);
    const session = await greet(other);
    const answer = await other.send({
      v: 1,
      id: id("2"),
      op: "setup_wallet",
      session,
      payload: {},
    });
    expect(answer).toMatchObject({ ok: false, error: { code: "internal" } });
    expect(JSON.stringify(other.answers)).not.toContain("MARKER");
  });

  it("when an exception or a refusal has one", async () => {
    const other = speak(
      serve({
        setup_wallet: async () => Promise.reject(new Error(marker.keySecret)),
        get_wallet: async () => ({
          ok: false,
          error: { code: "policy_denied", message: marker.keySecret } as never,
        }),
      }),
    );
    const session = await greet(other);
    await other.send({ v: 1, id: id("2"), op: "setup_wallet", session, payload: {} });
    await other.send({ v: 1, id: id("3"), op: "get_wallet", session, payload: {} });
    expect(other.answers).toHaveLength(3);
    expect(JSON.stringify(other.answers)).not.toContain("MARKER");
  });
});

describe("the agent", () => {
  /** A service that says hello and then answers with whatever a test wants. */
  function serveRaw(answer: (request: Record<string, unknown>) => unknown): Connection {
    const [agentEnd, serviceEnd] = connectionPair();
    const read = createFrameReader();
    serviceEnd.onData((bytes) => {
      for (const message of read(bytes) as Record<string, unknown>[]) {
        const head = { v: 1, id: message.id, op: message.op };
        const reply =
          message.op === "hello"
            ? { ...head, ok: true, result: { session: "5e".repeat(32), generation: 1 } }
            : answer(message);
        if (reply) serviceEnd.send(encodeFrame(reply));
        else serviceEnd.close();
      }
    });
    return agentEnd;
  }

  it("does not pass on an answer with a signature, and hangs up", async () => {
    const client = await connect(
      serveRaw(({ id: request, op }) => ({
        v: 1,
        id: request,
        op,
        ok: true,
        result: { state: "ready", signature: "0x51" },
      })),
    );
    expect(await client.call("setup_wallet", {})).toEqual(refuse("service_unavailable"));
    expect(await client.call("setup_wallet", {})).toEqual(refuse("service_unavailable"));
  });

  it("hangs up on an answer to a request that it did not make", async () => {
    const client = await connect(
      serveRaw(() => ({
        v: 1,
        id: id("f"),
        op: "setup_wallet",
        ok: true,
        result: { state: "ready" },
      })),
    );
    expect(await client.call("setup_wallet", {})).toEqual(refuse("service_unavailable"));
  });

  it("calls the outcome of a purchase unknown when the connection is lost", async () => {
    const client = await connect(serveRaw(() => undefined));
    const [bought, opened] = await Promise.all([
      client.call("buy_forecast", { entry, maxPrice: "50000" }),
      client.call("open_forecast", { entry }),
    ]);
    expect(bought).toEqual(refuse("pending_verification"));
    expect(opened).toEqual(refuse("service_unavailable"));
  });

  it("stops waiting, and ignores an answer that comes later", async () => {
    let calls = 0;
    const client = await connect(
      serve({
        setup_wallet: async () => {
          calls += 1;
          if (calls === 1) await new Promise((resolve) => setTimeout(resolve, 60));
          return ok({ state: "ready" });
        },
      }),
      30,
    );
    expect(await client.call("setup_wallet", {})).toEqual(refuse("service_unavailable"));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(await client.call("setup_wallet", {})).toEqual(ok({ state: "ready" }));
  });

  it("cancels, and the service says whether it came in time", async () => {
    const waitForCancel = (signal: AbortSignal) =>
      new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
    const client = await connect(
      serve({
        open_forecast: async (_, __, signal) => {
          await waitForCancel(signal);
          return refuse("cancelled");
        },
        buy_forecast: async (_, __, signal) => {
          await waitForCancel(signal);
          return ok({ operationId: `op_${id("a")}`, state: "submitted" });
        },
      }),
    );
    const controller = new AbortController();
    const calls = Promise.all([
      client.call("open_forecast", { entry }, controller.signal),
      client.call("buy_forecast", { entry, maxPrice: "50000" }, controller.signal),
    ]);
    controller.abort();
    expect(await calls).toEqual([
      refuse("cancelled"),
      ok({ operationId: `op_${id("a")}`, state: "submitted" }),
    ]);
    expect(await client.call("setup_wallet", {}, controller.signal)).toEqual(refuse("cancelled"));
  });
});
