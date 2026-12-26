import { describe, expect, it, vi } from "vitest";
import { ok, refuse } from "#/contracts/public";
import { connectIpc, createFrameReader, encodeFrame } from "#/ipc";
import {
  type ApprovalPayload,
  approvalSchema,
  hasCredential,
  type HostHandlers,
  hostOperations,
  MAX_HOST_FRAME_BYTES,
  openHostChannel,
  parseHostRequest,
  parseHostResponse,
  serviceOperations,
} from "#/ipc/host";
import { connectionPair } from "../support/connection";
import {
  changingResult,
  connectionId,
  entry,
  fakeBind,
  fakeCdpGate,
  fakeSignCall,
  fakeWalletService,
  marker,
  profileKey,
} from "../support/fakes";
import { serveAgent } from "#/wallet/service/serve-agent";
import vectors from "../vectors/host-v1.json" with { type: "json" };

describe("messages between the service and the native host", () => {
  it.each(vectors.requestsToHost)("the host accepts $name", ({ message }) => {
    expect(parseHostRequest(hostOperations, message)).toEqual(message);
  });
  it.each(vectors.invalidRequestsToHost)("the host refuses $name", ({ message }) => {
    expect(parseHostRequest(hostOperations, message)).toBeUndefined();
  });
  it.each(vectors.requestsToService)("the service accepts $name", ({ message }) => {
    expect(parseHostRequest(serviceOperations, message)).toEqual(message);
  });
  it.each(vectors.invalidRequestsToService)("the service refuses $name", ({ message }) => {
    expect(parseHostRequest(serviceOperations, message)).toBeUndefined();
  });
  it.each(vectors.answersOfHost)("the service accepts the answer $name", ({ message }) => {
    expect(parseHostResponse(hostOperations, message.op, message)).toEqual(message);
  });
  it.each(vectors.invalidAnswersOfHost)(
    "the service refuses an answer with $name",
    ({ message }) => {
      expect(parseHostResponse(hostOperations, message.op, message)).toBeUndefined();
    },
  );
  it("have an example of every operation", () => {
    const named = (list: { message: { op: string } }[]) =>
      [...new Set(list.map(({ message }) => message.op))].toSorted();
    expect(named(vectors.requestsToHost)).toEqual(Object.keys(hostOperations).toSorted());
    expect(named(vectors.requestsToService)).toEqual(Object.keys(serviceOperations).toSorted());
  });
});

it("a description of a tool that takes a key is not a key", () => {
  expect(hasCredential({ properties: { privateKey: { type: "string" } } })).toBe(false);
  expect(hasCredential({ nested: [{ wallet_secret: "x" }] })).toBe(true);
  expect(hasCredential("-----BEGIN EC PRIVATE KEY-----")).toBe(true);
});

const binding = "b1".repeat(32);
const id = (digit: string) => digit.repeat(32);
const start = { v: 1, id: id("1"), binding, op: "start", payload: { installationId: "install-1" } };

/** Plays the host by hand. `respond` answers what the service asks. */
function openPair(
  respond: (request: Record<string, unknown>) => unknown = () => undefined,
  overrides: Partial<HostHandlers> = {},
) {
  const [serviceEnd, hostEnd] = connectionPair();
  const done = async () => ok({});
  const handlers: HostHandlers = {
    start: done,
    agent_opened: done,
    agent_message: done,
    agent_closed: done,
    invalidate: done,
    window_action: async () => ok({ state: "disabled" }),
    stop: done,
    ...overrides,
  };
  const onEnd = vi.fn();
  const answers: Record<string, unknown>[] = [];
  const read = createFrameReader(MAX_HOST_FRAME_BYTES);
  hostEnd.onData((bytes) => {
    for (const message of read(bytes) as Record<string, unknown>[]) {
      if ("ok" in message) answers.push(message);
      else {
        const { v, id: request, op } = message;
        const reply = respond(message);
        if (reply)
          hostEnd.send(
            encodeFrame({ v, id: request, binding, op, ...reply }, MAX_HOST_FRAME_BYTES),
          );
      }
    }
  });
  const channel = openHostChannel(serviceEnd, handlers, onEnd);
  const send = async (message: unknown) => {
    hostEnd.send(encodeFrame(message, MAX_HOST_FRAME_BYTES));
    await new Promise((resolve) => setImmediate(resolve));
    return answers.at(-1);
  };
  return { channel, onEnd, send, hostEnd };
}

describe("the channel to the native host", () => {
  it("binds with the first message and then works in both directions", async () => {
    const { channel, send } = openPair(() => ({
      ok: true,
      result: { active: null, staged: profileKey },
    }));
    expect(await channel.call("credential_state", { profileId: "buyer" })).toEqual(
      refuse("service_unavailable"),
    );
    expect(await send(start)).toMatchObject({ op: "start", ok: true });
    expect(await channel.call("credential_state", { profileId: "buyer" })).toEqual(
      ok({ active: null, staged: profileKey }),
    );
  });

  it.each([
    ["another version", { ...start, v: 2 }],
    ["a request before the start", { ...start, op: "stop", payload: {} }],
  ])("ends on %s", async (_, message) => {
    const { onEnd, send } = openPair();
    await send(message);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it.each([
    [
      "another binding",
      { ...start, id: id("2"), op: "stop", payload: {}, binding: "a0".repeat(32) },
    ],
    ["a repeated request", start],
    ["a second start", { ...start, id: id("2") }],
    [
      "an answer that nobody asked for",
      { v: 1, id: id("2"), binding, op: "show_window", ok: true, result: {} },
    ],
  ])("ends on %s", async (_, message) => {
    const { onEnd, send } = openPair();
    await send(start);
    expect(onEnd).not.toHaveBeenCalled();
    await send(message);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("ends on a repeated id of a later request, without doing it twice", async () => {
    const agent_closed = vi.fn(async () => ok({}));
    const { onEnd, send } = openPair(undefined, { agent_closed });
    await send(start);
    const closed = { ...start, id: id("2"), op: "agent_closed", payload: { connectionId } };
    await send(closed);
    await send(closed);
    expect(agent_closed).toHaveBeenCalledOnce();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("ends on an answer with another binding", async () => {
    const { channel, onEnd, send } = openPair(() => ({
      ok: true,
      result: {},
      binding: "a0".repeat(32),
    }));
    await send(start);
    expect(await channel.call("show_window", { view: "setup" })).toEqual(
      refuse("service_unavailable"),
    );
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("answers with nothing but the schema, even when its own handler returns more", async () => {
    const { send } = openPair(undefined, {
      window_action: async () => ok({ state: "disabled", keySecret: marker.keySecret } as never),
    });
    await send(start);
    const action = { profileId: "buyer", generation: 1, action: { kind: "disconnect" } };
    const answer = await send({ ...start, id: id("2"), op: "window_action", payload: action });
    expect(answer).toMatchObject({ ok: false, error: { code: "internal" } });
    expect(JSON.stringify(answer)).not.toContain(marker.keySecret);
  });

  it.each(["toJSON", "getter"] as const)(
    "sends only the parsed host result despite a %s",
    async (trap) => {
      const result = changingResult(trap);
      const { send, hostEnd } = openPair(undefined, {
        window_action: async () => ok(result.value),
      });
      await send(start);
      const bytes: Uint8Array[] = [];
      hostEnd.onData((chunk) => bytes.push(chunk));
      const action = { profileId: "buyer", generation: 1, action: { kind: "reconnect" } };
      await send({ ...start, id: id("2"), op: "window_action", payload: action });
      expect(Buffer.concat(bytes).toString()).not.toContain(marker.keySecret);
      expect(createFrameReader()(Buffer.concat(bytes))).toEqual([
        { v: 1, id: id("2"), binding, op: "window_action", ok: true, result: { state: "ready" } },
      ]);
      expect(result.reads()).toBe(1);
    },
  );

  it("ends when an answer brings a credential, and passes on nothing", async () => {
    const { channel, onEnd, send } = openPair(() => ({
      ok: true,
      result: { staged: profileKey, keySecret: marker.keySecret },
    }));
    await send(start);
    expect(await channel.call("import_credentials", { profileId: "buyer" })).toEqual(
      refuse("service_unavailable"),
    );
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("answers open calls when the host is gone", async () => {
    const { channel, hostEnd, onEnd, send } = openPair();
    await send(start);
    const waiting = channel.call("show_window", { view: "setup" });
    hostEnd.close();
    expect(await waiting).toEqual(refuse("service_unavailable"));
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("does not send a request that the host would refuse", async () => {
    const { channel, onEnd, send } = openPair();
    await send(start);
    const payload = { purpose: "read_account", profile: profileKey, command: "export" } as never;
    expect(await channel.call("open_cdp", payload)).toEqual(refuse("invalid_request"));
    expect(onEnd).not.toHaveBeenCalled();
  });

  it("tells the host nothing about an unexpected error", async () => {
    const { send } = openPair(undefined, {
      stop: async () => Promise.reject(new Error(marker.keySecret)),
    });
    await send(start);
    expect(await send({ ...start, id: id("2"), op: "stop", payload: {} })).toEqual({
      v: 1,
      id: id("2"),
      binding,
      op: "stop",
      ok: false,
      error: { code: "internal" },
    });
  });
});

describe("one synthetic signature on the private channel", () => {
  const signature = "MARKER-SIGNATURE";
  const payment = vectors.requestsToHost.find(
    ({ message }) => message.op === "request_approval" && message.payload.action?.kind === "pay",
  );
  const request = approvalSchema.parse(payment?.message.payload);
  const sign = { purpose: "sign", request } as const;

  async function signingPair() {
    const gate = fakeCdpGate<ApprovalPayload>();
    const connections = new Map<string, ReturnType<typeof gate.open>>();
    const views: unknown[] = [];
    const { channel, send } = openPair(({ op, payload }) => {
      switch (op) {
        case "request_approval": {
          const approval = approvalSchema.parse(payload);
          gate.approve(approval);
          return { ok: true, result: { expiresAt: approval.deadline } };
        }
        case "open_cdp": {
          const purpose = hostOperations.open_cdp.payload.parse(payload);
          const connection = gate.open(purpose.purpose === "sign" ? purpose.request : undefined);
          if (!connection) return refuse("cancelled");
          const cdpId = String(connections.size + 1).padStart(32, "0");
          connections.set(cdpId, connection);
          return { ok: true, result: { cdpId } };
        }
        case "cdp_exchange": {
          const { cdpId, message } = hostOperations.cdp_exchange.payload.parse(payload);
          if (!connections.get(cdpId)?.allows(message) || message.method !== "tools/call")
            return refuse("provider_unavailable");
          return {
            ok: true,
            result: { message: { jsonrpc: "2.0", id: message.id, result: { signature } } },
          };
        }
        case "publish_view":
          views.push(payload);
          return { ok: true, result: {} };
        default:
          return refuse("invalid_request");
      }
    });
    await send(start);
    return { channel, views };
  }

  it("refuses signing on a read connection even with approval", async () => {
    const { channel } = await signingPair();
    expect((await channel.call("request_approval", request)).ok).toBe(true);
    const read = await channel.call("open_cdp", { purpose: "read_account", profile: profileKey });
    if (!read.ok) throw new Error(read.error.code);
    expect(
      await channel.call("cdp_exchange", {
        ...read.value,
        message: fakeSignCall(request.requestId),
      }),
    ).toEqual(refuse("provider_unavailable"));
  });

  it("consumes consent on a changed payment and refuses a retry", async () => {
    const { channel } = await signingPair();
    expect((await channel.call("request_approval", request)).ok).toBe(true);
    if (request.action.kind !== "pay") throw new Error("Missing payment");
    const changed = { ...request, action: { ...request.action, orderId: "other" } };
    expect(await channel.call("open_cdp", { purpose: "sign", request: changed })).toEqual(
      refuse("cancelled"),
    );
    expect(await channel.call("open_cdp", sign)).toEqual(refuse("cancelled"));
  });

  it("delivers the marker once to the service and keeps it out of agent frames and the public view", async () => {
    const { channel, views } = await signingPair();
    const [agent, service] = connectionPair();
    const frames: Uint8Array[] = [];
    agent.onData((bytes) => frames.push(bytes));
    const received = vi.fn();
    // Stop before submission. The same operation is visible to the agent and the window.
    const view = { operationId: `op_${"0a".repeat(16)}`, state: "cancelled" } as const;
    const { operationId } = view;
    serveAgent(service, {
      bind: fakeBind(),
      service: fakeWalletService({
        buy_forecast: async (caller, input) => {
          const approval = {
            ...request,
            caller: { ...request.caller, connectionId: caller.connectionId },
            action: { ...request.action, entry: input.entry },
          };
          const consent = await channel.call("request_approval", approval);
          if (!consent.ok) return consent;
          const purpose = { purpose: "sign", request: structuredClone(approval) } as const;
          const opened = await channel.call("open_cdp", purpose);
          if (!opened.ok) return opened;
          const exchange = { ...opened.value, message: fakeSignCall(approval.requestId) };
          const result = await channel.call("cdp_exchange", exchange);
          if (!result.ok) return result;
          received(result.value.message);
          await channel.call("publish_view", { view });
          return ok(view);
        },
        get_purchase_status: async (_, input) =>
          input.operationId === operationId ? ok({ ...view, entry }) : refuse("not_found"),
      }),
    });
    const client = await connectIpc(agent, {
      installationId: profileKey.installationId,
      profileId: profileKey.profileId,
    });
    if (!client.ok) throw new Error(client.error.code);
    const purchase = await client.value.call("buy_forecast", { entry, maxPrice: "50000" });
    expect(received).toHaveBeenCalledExactlyOnceWith({
      jsonrpc: "2.0",
      id: 1,
      result: { signature },
    });
    expect(purchase).toEqual(ok({ operationId, state: "cancelled" }));
    const status = await client.value.call("get_purchase_status", { operationId });
    expect(status).toEqual(ok({ operationId, state: "cancelled", entry }));
    expect(views).toEqual([{ view: { operationId, state: "cancelled" } }]);
    expect(createFrameReader()(Buffer.concat(frames))).toHaveLength(3);
    expect(Buffer.concat(frames).toString()).not.toContain(signature);
    expect(JSON.stringify({ purchase, status, views })).not.toContain(signature);
    client.value.close();
  });

  it("refuses a different operation on an approved signing connection", async () => {
    const { channel } = await signingPair();
    expect((await channel.call("request_approval", request)).ok).toBe(true);
    const opened = await channel.call("open_cdp", sign);
    if (!opened.ok) throw new Error(opened.error.code);
    expect(
      await channel.call("cdp_exchange", { ...opened.value, message: fakeSignCall(id("f")) }),
    ).toEqual(refuse("provider_unavailable"));
  });

  it("rejects another exchange or opening on the same consent", async () => {
    const { channel } = await signingPair();
    expect((await channel.call("request_approval", request)).ok).toBe(true);
    const opened = await channel.call("open_cdp", sign);
    if (!opened.ok) throw new Error(opened.error.code);
    const exchange = { ...opened.value, message: fakeSignCall(request.requestId) };
    expect((await channel.call("cdp_exchange", exchange)).ok).toBe(true);
    expect(await channel.call("cdp_exchange", exchange)).toEqual(refuse("provider_unavailable"));
    expect(await channel.call("open_cdp", sign)).toEqual(refuse("cancelled"));
  });
});
