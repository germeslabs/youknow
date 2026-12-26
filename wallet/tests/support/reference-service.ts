import { randomBytes } from "node:crypto";
import { refuse, type Result } from "#/contracts/public";
import type { BoundCaller, PeerEvidence, PlatformGuard, WalletService } from "#/contracts/service";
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
 * How the service end of the channel behaves. A reference for the service in Rust and a peer for tests, NOT the product:
 * the trusted service is native. It serves one connection.
 */
export function serveReference(
  connection: Connection,
  { peer, guard, service }: { peer: PeerEvidence; guard: PlatformGuard; service: WalletService },
): void {
  const read = createFrameReader();
  const seen = new Set<string>();
  const running = new Map<string, AbortController>();
  let bound: { session: string; caller: BoundCaller } | undefined;
  let isOpen = true;

  connection.onClose(() => {
    isOpen = false;
    // The agent is gone, so nobody waits for a consent. A purchase that was handed over goes on in the journal.
    for (const controller of running.values()) controller.abort();
  });
  connection.onData((bytes) => {
    if (!isOpen) return;
    try {
      for (const message of read(bytes)) void receive(message).catch(() => connection.close());
    } catch {
      connection.close();
    }
  });

  async function receive(message: unknown): Promise<void> {
    const start = anyVersionSchema.parse(message);
    if (start.v !== IPC_VERSION) {
      reply(start.id, start.op, refuse("unsupported_version"));
      return connection.close();
    }
    if (seen.has(start.id) || seen.size >= MAX_REQUESTS) return connection.close();
    seen.add(start.id);
    const parsed = requestSchema.safeParse(message);
    if (!parsed.success) {
      reply(start.id, start.op, refuse("invalid_request"));
      return;
    }
    const answer = await handle(parsed.data);
    if (isOpen) reply(parsed.data.id, parsed.data.op, answer);
  }

  async function handle(request: IpcRequest): Promise<Result<unknown>> {
    if (request.op === "hello") {
      if (bound) return refuse("unbound");
      const { installationId, profileId } = request.payload;
      const verified = await guard.verifyPeer(peer, { installationId, profileId, generation: 0 });
      if (!verified.ok) return verified;
      bound = { session: randomBytes(32).toString("hex"), caller: verified.value };
      return {
        ok: true,
        value: { session: bound.session, generation: verified.value.profile.generation },
      };
    }
    if (!bound || request.session !== bound.session) return refuse("unbound");
    if (request.op === "cancel") {
      const target = running.get(request.payload.requestId);
      target?.abort();
      return { ok: true, value: { outcome: target ? "requested" : "unknown" } };
    }
    const controller = new AbortController();
    running.set(request.id, controller);
    try {
      return await callService(service, bound.caller, request, controller.signal);
    } catch {
      // The text of an unexpected error may hold anything, so it stays here.
      return refuse("internal");
    } finally {
      running.delete(request.id);
    }
  }

  function reply(id: string, op: string, answer: Result<unknown>): void {
    const head = { v: IPC_VERSION, id, op };
    const message = answer.ok
      ? { ...head, ok: true, result: answer.value }
      : { ...head, ok: false, error: answer.error };
    // The last gate: whatever does not fit the schema, such as a signature in a result or a text of the provider in a
    // refusal, never leaves the service. An operation that we do not know can only be refused.
    const isSafe = isOperation(op)
      ? parseResponse(op, message) !== undefined
      : refusalSchema.safeParse(message).success;
    connection.send(encodeFrame(isSafe ? message : { ...head, ...refuse("internal") }));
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
