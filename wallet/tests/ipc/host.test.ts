import { describe, expect, it, vi } from "vitest";
import { ok, refuse } from "#/contracts/public";
import { createFrameReader, encodeFrame } from "#/ipc";
import {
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
import { connectionId, marker, profileKey, quote } from "../support/fakes";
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

  it("carries a signature to the service only, as the answer of the CLI", async () => {
    const signature = `0x${"51".repeat(64)}1b`;
    const { channel, send } = openPair(({ op }) =>
      op === "open_cdp"
        ? { ok: true, result: { cdpId: id("c") } }
        : { ok: true, result: { message: { jsonrpc: "2.0", id: 1, result: { signature } } } },
    );
    await send(start);
    await channel.call("open_cdp", { purpose: "read_account", profile: profileKey });
    const answer = await channel.call("cdp_exchange", {
      cdpId: id("c"),
      message: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { arguments: { typedData: quote.typedData } },
      },
    });
    expect(answer).toMatchObject({ ok: true, value: { message: { result: { signature } } } });
  });
});
