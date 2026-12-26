import { type ErrorCode, ok, refuse, type Result, type WireError } from "#/contracts/public";
import type { Connection } from "../client";
import { createFrameReader, encodeFrame } from "../frames";
import {
  HOST_VERSION,
  type HostOperations,
  hostOperations,
  MAX_HOST_FRAME_BYTES,
  parseHostRequest,
  parseHostResponse,
  type PayloadOf,
  type ResultOf,
  type ServiceOperations,
  serviceOperations,
} from "./protocol";

export type HostHandlers = {
  [Op in keyof ServiceOperations]: (
    payload: PayloadOf<ServiceOperations, Op>,
  ) => Promise<Result<ResultOf<ServiceOperations, Op>>>;
};

export type HostChannel = {
  /** Never throws. `service_unavailable` before `start` and after the end of the channel. */
  call: <Op extends keyof HostOperations>(
    op: Op,
    payload: PayloadOf<HostOperations, Op>,
  ) => Promise<Result<ResultOf<HostOperations, Op>>>;
};

type Pending = {
  op: string;
  settle: (answer: { ok: true; result: unknown } | { ok: false; error: WireError }) => void;
};

const CALL_TIMEOUT_MS = 25_000;
/** The owner reads, looks for a file or confirms. */
const OWNER_TIMEOUT_MS = 10 * 60_000;
const waitsForOwner: readonly string[] = ["import_credentials", "request_approval"];

/**
 * The service end of the channel to the native host, over the pipes with which the host has started this process. Both
 * sides ask and answer. Anything unexpected ends the channel, and `onEnd` has to end the service: without its host it
 * must do nothing.
 */
export function openHostChannel(
  connection: Connection,
  handlers: HostHandlers,
  onEnd: () => void,
): HostChannel {
  const pending = new Map<string, Pending>();
  const timedOut = new Set<string>();
  const seen = new Set<string>();
  const read = createFrameReader(MAX_HOST_FRAME_BYTES);
  let binding: string | undefined;
  let isOpen = true;

  const end = () => {
    if (!isOpen) return;
    isOpen = false;
    for (const { settle } of pending.values()) settle(refuse("service_unavailable"));
    connection.close();
    onEnd();
  };
  connection.onClose(end);
  connection.onData((bytes) => {
    if (!isOpen) return;
    try {
      for (const message of read(bytes)) receive(message);
    } catch {
      end();
    }
  });

  function receive(message: unknown): void {
    const { v, id, ok: isAnswer } = (message ?? {}) as { v?: unknown; id?: unknown; ok?: unknown };
    if (v !== HOST_VERSION || typeof id !== "string") throw new Error("Unexpected host message");
    if (isAnswer !== undefined) {
      if (timedOut.delete(id)) return;
      const waiting = pending.get(id);
      const answer = waiting && parseHostResponse(hostOperations, waiting.op, message);
      if (!answer || answer.binding !== binding) throw new Error("Unexpected answer of the host");
      waiting.settle(answer);
      return;
    }
    const request = parseHostRequest(serviceOperations, message);
    if (!request || seen.has(id)) throw new Error("Unexpected request of the host");
    if (request.op === "start" ? binding !== undefined : binding !== request.binding) {
      throw new Error("The host is not bound to this service");
    }
    binding ??= request.binding;
    seen.add(id);
    void answerRequest(request.op as keyof ServiceOperations, id, request.payload);
  }

  async function answerRequest(
    op: keyof ServiceOperations,
    id: string,
    payload: unknown,
  ): Promise<void> {
    const handle = handlers[op] as (payload: unknown) => Promise<Result<unknown>>;
    // The text of an unexpected error may hold anything, so it stays here.
    const answer = await handle(payload).catch(() => refuse("internal"));
    const headOfAnswer = { v: HOST_VERSION, id, binding, op };
    const message = answer.ok
      ? { ...headOfAnswer, ok: true, result: answer.value ?? {} }
      : { ...headOfAnswer, ok: false, error: answer.error };
    const isSafe = parseHostResponse(serviceOperations, op, message) !== undefined;
    send(isSafe ? message : { ...headOfAnswer, ...refuse("internal") });
  }

  function send(message: unknown): void {
    if (!isOpen) return;
    try {
      connection.send(encodeFrame(message, MAX_HOST_FRAME_BYTES));
    } catch {
      end();
    }
  }

  return {
    call: (op, payload) => {
      const refuseNow = (code: ErrorCode) => Promise.resolve(refuse(code));
      if (!isOpen || binding === undefined) return refuseNow("service_unavailable");
      const id = crypto.randomUUID().replaceAll("-", "");
      const request = parseHostRequest(hostOperations, {
        v: HOST_VERSION,
        id,
        binding,
        op,
        payload,
      });
      if (!request) return refuseNow("invalid_request");
      return new Promise((resolve) => {
        const timer = setTimeout(
          () => {
            pending.delete(id);
            timedOut.add(id);
            resolve(refuse("service_unavailable"));
          },
          waitsForOwner.includes(op) ? OWNER_TIMEOUT_MS : CALL_TIMEOUT_MS,
        );
        pending.set(id, {
          op,
          settle: (answer) => {
            clearTimeout(timer);
            pending.delete(id);
            // `parseHostResponse` has checked the result against this very operation.
            resolve(
              answer.ok
                ? ok(answer.result as ResultOf<HostOperations, typeof op>)
                : { ok: false, error: answer.error },
            );
          },
        });
        send(request);
      });
    },
  };
}
