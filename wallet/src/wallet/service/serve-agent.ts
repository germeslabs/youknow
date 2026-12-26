import { randomBytes } from "node:crypto";
import { refuse, type Result } from "#/contracts/public";
import type { BoundCaller, WalletService } from "#/contracts/service";
import {
  anyVersionSchema,
  type Connection,
  createFrameReader,
  encodeFrame,
  IPC_VERSION,
  type IpcOperation,
  type IpcRequest,
  isWalletTool,
  parseResponse,
  refusalSchema,
  requestSchema,
} from "#/ipc";

const MAX_REQUESTS = 10_000;

/**
 * The service end of the channel of one agent. The native host has verified the process before this connection exists.
 * `bind` decides whether that process may use the profile it names, and with which generation.
 */
export function serveAgent(
  connection: Connection,
  {
    bind,
    service,
  }: {
    bind: (wanted: { installationId: string; profileId: string }) => Promise<Result<BoundCaller>>;
    service: WalletService;
  },
): void {
  const read = createFrameReader();
  const seen = new Set<string>();
  const running = new Map<string, AbortController>();
  let state:
    | { phase: "unbound" | "binding" | "closed" }
    | { phase: "bound"; session: string; caller: BoundCaller } = { phase: "unbound" };

  const isClosed = () => state.phase === "closed";
  function end() {
    state = { phase: "closed" };
    // The agent is gone, so nobody waits for a consent. A purchase that was handed over goes on in the journal.
    for (const controller of running.values()) controller.abort();
  }
  function close() {
    if (isClosed()) return;
    end();
    connection.close();
  }

  connection.onClose(end);
  connection.onData((bytes) => {
    if (isClosed()) return;
    try {
      for (const message of read(bytes)) {
        receive(message);
        if (isClosed()) break;
      }
    } catch {
      close();
    }
  });

  // Check the envelope synchronously so a terminal frame stops the whole batch.
  function receive(message: unknown): void {
    const start = anyVersionSchema.parse(message);
    if (start.v !== IPC_VERSION) {
      reply(start.id, start.op, refuse("unsupported_version"));
      return close();
    }
    if (seen.has(start.id) || seen.size >= MAX_REQUESTS) return close();
    seen.add(start.id);
    const parsed = requestSchema.safeParse(message);
    if (!parsed.success) {
      reply(start.id, start.op, refuse("invalid_request"));
      return;
    }
    void dispatch(parsed.data).catch(close);
  }

  async function dispatch(request: IpcRequest): Promise<void> {
    const { id, op } = request;
    if (request.op === "hello") {
      if (state.phase !== "unbound") return reply(id, op, refuse("unbound"));
      state = { phase: "binding" };
      const verified = await bind(request.payload);
      if (isClosed()) return;
      if (!verified.ok) {
        reply(id, op, verified);
        return close();
      }
      const session = randomBytes(32).toString("hex");
      state = { phase: "bound", session, caller: verified.value };
      return reply(id, op, {
        ok: true,
        value: { session, generation: verified.value.profile.generation },
      });
    }
    if (state.phase !== "bound" || request.session !== state.session)
      return reply(id, op, refuse("unbound"));
    if (request.op === "cancel") {
      const target = running.get(request.payload.requestId);
      target?.abort();
      return reply(id, op, { ok: true, value: { outcome: target ? "requested" : "unknown" } });
    }
    const controller = new AbortController();
    running.set(id, controller);
    let answer: Result<unknown>;
    try {
      answer = await callService(service, state.caller, request, controller.signal);
    } catch {
      // The text of an unexpected error may hold anything, so it stays here.
      answer = refuse("internal");
    } finally {
      running.delete(id);
    }
    if (!isClosed()) reply(id, op, answer);
  }

  function reply(id: string, op: string, answer: Result<unknown>): void {
    const head = { v: IPC_VERSION, id, op };
    const message = answer.ok
      ? { ...head, ok: true, result: answer.value }
      : { ...head, ok: false, error: answer.error };
    // The last gate: whatever does not fit the schema, such as a signature in a result or a text of the provider in a
    // refusal, never leaves the service. An operation that we do not know can only be refused.
    const parsed = isOperation(op)
      ? parseResponse(op, message)
      : refusalSchema.safeParse(message).data;
    connection.send(encodeFrame(parsed ?? { ...head, ...refuse("internal") }));
  }
}

const isOperation = (op: string): op is IpcOperation =>
  op === "hello" || op === "cancel" || isWalletTool(op);

function callService(
  service: WalletService,
  caller: BoundCaller,
  request: Exclude<IpcRequest, { op: "hello" | "cancel" }>,
  signal: AbortSignal,
): Promise<Result<unknown>> {
  switch (request.op) {
    case "setup_wallet":
      return service.setup_wallet(caller, request.payload, signal);
    case "get_wallet":
      return service.get_wallet(caller, request.payload, signal);
    case "buy_forecast":
      return service.buy_forecast(caller, request.payload, signal);
    case "get_purchase_status":
      return service.get_purchase_status(caller, request.payload, signal);
    case "open_forecast":
      return service.open_forecast(caller, request.payload, signal);
  }
}
