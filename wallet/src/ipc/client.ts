import { type ErrorCode, ok, refuse, type Result, type WalletTool } from "#/contracts/public";
import { createFrameReader, encodeFrame } from "./frames";
import {
  IPC_VERSION,
  type IpcOperation,
  type IpcPayload,
  type IpcResult,
  parseResponse,
  requestSchema,
} from "./protocol";

/** One open connection to the service. How it is made on each system is not known here. */
export type Connection = {
  send: (bytes: Uint8Array) => void;
  onData: (listener: (bytes: Uint8Array) => void) => void;
  /** Called once, also when `close` was ours. */
  onClose: (listener: () => void) => void;
  close: () => void;
};

export type IpcClient = {
  /** Never throws. A refusal of the service and a lost connection are both values. */
  call: <Op extends WalletTool>(
    op: Op,
    payload: IpcPayload<Op>,
    signal?: AbortSignal,
  ) => Promise<Result<IpcResult<Op>>>;
  close: () => void;
};

type Pending = {
  op: IpcOperation;
  settle: (response: unknown) => boolean;
  fail: (code: ErrorCode) => void;
};

const CALL_TIMEOUT_MS = 25_000;

/**
 * After a lost connection the outcome of a purchase is unknown, and "not available" would invite the model to pay again.
 */
const lostAnswer = (op: IpcOperation): ErrorCode =>
  op === "buy_forecast" ? "pending_verification" : "service_unavailable";

/** Connects to the service as one profile. The service decides whether this process may use it. */
export async function connectIpc(
  connection: Connection,
  profile: { installationId: string; profileId: string },
  timeoutMs: number = CALL_TIMEOUT_MS,
): Promise<Result<IpcClient>> {
  const pending = new Map<string, Pending>();
  /** Their answers may still come, and are ignored. */
  const timedOut = new Set<string>();
  let isClosed = false;

  const fail = () => {
    isClosed = true;
    for (const { op, fail: end } of pending.values()) end(lostAnswer(op));
    pending.clear();
  };
  connection.onClose(fail);

  const read = createFrameReader();
  connection.onData((bytes) => {
    if (isClosed) return;
    try {
      for (const message of read(bytes)) {
        const id = (message as { id?: unknown } | null)?.id;
        if (typeof id === "string" && timedOut.delete(id)) continue;
        const waiting = typeof id === "string" ? pending.get(id) : undefined;
        // An answer that nobody asked for, or one of a wrong form: this is not the service we know.
        if (!waiting?.settle(message)) throw new Error("Unexpected IPC message");
      }
    } catch {
      fail();
      connection.close();
    }
  });

  function send<Op extends IpcOperation>(
    op: Op,
    payload: IpcPayload<Op>,
    session?: string,
  ): Sent<Op> {
    const id = crypto.randomUUID().replaceAll("-", "");
    const request = requestSchema.safeParse({
      v: IPC_VERSION,
      id,
      op,
      ...(session && { session }),
      payload,
    });
    if (!request.success) return { id, answer: Promise.resolve(refuse("invalid_request")) };
    if (isClosed) return { id, answer: Promise.resolve(refuse("service_unavailable")) };
    const answer = new Promise<Result<IpcResult<Op>>>((resolve) => {
      const end = (result: Result<IpcResult<Op>>) => {
        clearTimeout(timer);
        pending.delete(id);
        resolve(result);
      };
      const timer = setTimeout(() => {
        timedOut.add(id);
        end(refuse(lostAnswer(op)));
      }, timeoutMs);
      pending.set(id, {
        op,
        fail: (code) => end(refuse(code)),
        settle: (message) => {
          const response = parseResponse(op, message);
          if (!response) return false;
          end(response.ok ? ok(response.result) : { ok: false, error: response.error });
          return true;
        },
      });
      try {
        connection.send(encodeFrame(request.data));
      } catch {
        fail();
        connection.close();
      }
    });
    return { id, answer };
  }

  const hello = await send("hello", profile).answer;
  if (!hello.ok) {
    connection.close();
    return hello;
  }
  const { session } = hello.value;

  return {
    ok: true,
    value: {
      call: async (op, payload, signal) => {
        if (signal?.aborted) return refuse("cancelled");
        const { id, answer } = send(op, payload, session);
        // The service answers the call itself: `cancelled`, or its usual result when it is too late to cancel.
        const cancel = () => void send("cancel", { requestId: id }, session);
        signal?.addEventListener("abort", cancel, { once: true });
        return answer.finally(() => signal?.removeEventListener("abort", cancel));
      },
      close: () => connection.close(),
    },
  };
}

type Sent<Op extends IpcOperation> = { id: string; answer: Promise<Result<IpcResult<Op>>> };
