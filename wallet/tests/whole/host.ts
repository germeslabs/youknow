import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { onTestFinished, vi } from "vitest";
import { type View, viewSchema } from "#/contracts/public";
import type { CdpConnection } from "#/contracts/service";
import { type Connection, createFrameReader, encodeFrame } from "#/ipc";
import {
  type ApprovalPayload,
  approvalSchema,
  hostOperations,
  MAX_HOST_FRAME_BYTES,
  parseHostRequest,
} from "#/ipc/host";
import { createServiceLink } from "#/ipc/transport";
import { createMarketClient } from "#/market/public/market-client";
import { createServer } from "#/server/create-server";
import { owner } from "../approval/setup";
import { policy, projectId } from "../policies/examples";
import { stubHost } from "../provider/stub";
import { createFakeMarket } from "../server/fake-market";
import { connectionPair } from "../support/connection";
import { profileKey } from "../support/fakes";
import { openWorld } from "./world";

type Hex = `0x${string}`;
type Reply = { ok: true; result: unknown } | { ok: false; error: { code: string } };
type Request = { id: string; op: string; payload: Record<string, unknown> };

export const buyer = owner.address.toLowerCase() as Hex;
const { installationId } = profileKey;
const profile = { installationId, profileId: "buyer" };
const id = () => crypto.randomUUID().replaceAll("-", "");

/**
 * The whole wallet: the MCP client of an agent, the local server, the service in its own process with its real parts, and
 * the Coinbase adapter with the stand-in of the CLI. This file plays the native app: it keeps the credentials, asks the
 * owner and lets one approved signature through. The key is made up from a repeated digit.
 */
export async function startWallet({ isProven = true } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "youknow-whole-"));
  const world = openWorld(folder);
  world.set({
    now: 1_800_000_000,
    start: 1_800_000_900,
    price: "50000",
    onSubmit: "pay",
    safeLag: 60,
  });
  const cli = stubHost({
    accounts: [[{ address: buyer, name: "buyer", policies: [projectId] }]],
    projectPolicies: [[policy()]],
    accountPolicies: { [projectId]: policy() },
  });

  const app = {
    /** What the app keeps. It outlives the service. */
    active: null as object | null,
    staged: null as object | null,
    generation: 0,
    isLocked: false,
    isIsolated: true,
    /** The owner in front of the prompt. */
    decide: async (): Promise<"approve" | "consent_declined"> => "approve",
    /** While the CLI has the request and has not signed yet. */
    whileSigning: async () => {},
    asked: [] as ApprovalPayload[],
    signatures: [] as Hex[],
    /** Every time the store of the system has to give out keys. */
    keysUsed: [] as ("read" | "sign")[],
    withdrawn: [] as { scope: string }[],
    views: [] as View[],
  };
  const approved = new Map<string, string>();
  const agents = new Map<string, Connection>();

  function startProcess() {
    const child = spawn(
      process.execPath,
      [
        "--import",
        join(import.meta.dirname, "hooks.ts"),
        join(import.meta.dirname, "service-process.ts"),
        folder,
        ...(isProven ? ["proven"] : []),
      ],
      { stdio: ["pipe", "pipe", "inherit"] },
    );
    const ended = once(child, "exit");
    let isGone = false;
    const binding = id() + id();
    const waiting = new Map<string, (reply: Reply) => void>();
    const cdp = new Map<string, { connection: CdpConnection; request?: ApprovalPayload }>();
    const gone: Reply = { ok: false, error: { code: "service_unavailable" } };
    void ended.then(() => {
      isGone = true;
      for (const answer of waiting.values()) answer(gone);
      for (const { connection } of cdp.values()) connection.close();
    });
    child.stdin.on("error", () => {});
    const send = (message: object) =>
      child.stdin.write(encodeFrame({ v: 1, binding, ...message }, MAX_HOST_FRAME_BYTES));

    async function serve({ op, payload }: Request): Promise<object | string> {
      const input = payload;
      switch (op) {
        case "publish_view":
          app.views.push(viewSchema.parse(input.view));
          return {};
        case "readiness":
          // The real host knows its connections too.
          if (!agents.has(input.connectionId as string)) return "unbound";
          return app.isIsolated
            ? { mode: "wallet" }
            : { mode: "reads_only", reason: "unproven_isolation" };
        case "credential_state":
          return app.isLocked ? "wallet_locked" : { active: app.active, staged: app.staged };
        case "import_credentials":
          app.generation += 1;
          app.staged = { ...profile, generation: app.generation };
          return { staged: app.staged };
        case "commit_credentials":
          app.active = { profile: input.profile, address: input.address };
          app.staged = null;
          return {};
        case "erase_credentials":
          app.active = null;
          app.staged = null;
          return {};
        case "request_approval": {
          const request = approvalSchema.parse(payload);
          app.asked.push(request);
          const decision = await app.decide();
          if (decision !== "approve") return decision;
          approved.set(request.requestId, JSON.stringify(request));
          return { expiresAt: request.deadline };
        }
        case "withdraw_approvals":
          app.withdrawn.push(input as { scope: string });
          if (input.scope === "request") approved.delete(input.requestId as string);
          else approved.clear();
          return {};
        case "open_cdp": {
          if (app.isLocked) return "wallet_locked";
          const request = input.request as ApprovalPayload | undefined;
          if (request) {
            const known = approved.get(request.requestId);
            approved.delete(request.requestId);
            if (known !== JSON.stringify(request)) return "cancelled";
          }
          app.keysUsed.push(request ? "sign" : "read");
          const opened = await cli.openCdp({ kind: "read_account", profile: profileKey });
          if (!opened.ok) return opened.error.code;
          if (isGone) {
            opened.value.close();
            return "service_unavailable";
          }
          const cdpId = id();
          cdp.set(cdpId, { connection: opened.value, ...(request && { request }) });
          return { cdpId };
        }
        case "cdp_exchange": {
          const { connection, request } = cdp.get(input.cdpId as string) ?? {};
          if (!connection) return "provider_unavailable";
          const message = input.message as Record<string, unknown> & { params?: Call };
          if (request && message.method === "tools/call") {
            await app.whileSigning();
            const signature = await sign(message.params as Call);
            app.signatures.push(signature);
            const text = JSON.stringify({ signature });
            const result = { content: [{ type: "text", text }], isError: false };
            return { message: { jsonrpc: "2.0", id: message.id, result } };
          }
          const answer = await connection.exchange(message);
          return answer.ok ? { message: answer.value ?? null } : answer.error.code;
        }
        case "close_cdp":
          cdp.get(input.cdpId as string)?.connection.close();
          cdp.delete(input.cdpId as string);
          return {};
        case "agent_send":
          agents.get(input.connectionId as string)?.send(encodeFrame(input.message as object));
          return {};
        case "agent_close":
          agents.get(input.connectionId as string)?.close();
          return {};
        default:
          return {};
      }
    }

    const read = createFrameReader(MAX_HOST_FRAME_BYTES);
    child.stdout.on("data", (bytes: Uint8Array) => {
      for (const message of read(bytes) as (Request | (Reply & { id: string }))[]) {
        if ("ok" in message) {
          waiting.get(message.id)?.(message);
          continue;
        }
        const { op } = message;
        if (!parseHostRequest(hostOperations, message)) throw new Error(`Not a request: ${op}`);
        void serve(message).then((answer) =>
          send(
            typeof answer === "string"
              ? { id: message.id, op, ok: false, error: { code: answer } }
              : { id: message.id, op, ok: true, result: answer },
          ),
        );
      }
    });
    const ask = (op: string, payload: object) => {
      const one = id();
      const reply = new Promise<Reply>((resolve) => waiting.set(one, resolve));
      send({ id: one, op, payload });
      return reply;
    };
    return { child, ended, ask };
  }

  let service = startProcess();
  const begin = async () => {
    const started = await service.ask("start", { installationId });
    if (!started.ok) throw new Error("The service did not start");
  };
  await begin();

  /** Like the socket of the app: a new connection for every client, and for nobody while the service is gone. */
  async function connect(onOpen: (connectionId: string) => void) {
    if (service.child.exitCode !== null || service.child.signalCode !== null) return undefined;
    const current = service;
    const [agentEnd, socket] = connectionPair();
    const connectionId = id();
    agents.set(connectionId, socket);
    const read = createFrameReader();
    socket.onData((bytes) => {
      for (const message of read(bytes))
        void current.ask("agent_message", { connectionId, message });
    });
    socket.onClose(() => {
      agents.delete(connectionId);
      // The native part does both by itself.
      approved.clear();
      void current.ask("agent_closed", { connectionId });
    });
    await current.ask("agent_opened", { connectionId, client: "codex" });
    onOpen(connectionId);
    return agentEnd;
  }

  async function startAgent() {
    let connectionId = "";
    const link = createServiceLink(profile, () => connect((opened) => (connectionId = opened)));
    const market = createMarketClient({ fetch: createFakeMarket().fetch });
    const server = createServer(market, link);
    const client = new Client({ name: "test", version: "1" });
    const [clientEnd, serverEnd] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverEnd), client.connect(clientEnd)]);
    const call = async (name: string, input: object = {}) => {
      const answer = await client.callTool({ name, arguments: { ...input } });
      if (!answer.isError) return answer.structuredContent as Record<string, unknown>;
      const [first] = answer.content;
      const { error } = JSON.parse(first?.type === "text" ? first.text : "") as {
        error: { code: string };
      };
      return { refused: error.code } as Record<string, unknown>;
    };
    onTestFinished(async () => {
      link.close();
      await client.close();
    });
    return { call, leave: () => agents.get(connectionId)?.close() };
  }

  async function kill() {
    service.child.kill("SIGKILL");
    await service.ended;
    // The app closes the connections of the agents, and nothing agreed or started survives.
    approved.clear();
    for (const socket of agents.values()) socket.close();
  }
  onTestFinished(async () => {
    await kill();
    await cli.stopped();
    rmSync(folder, { recursive: true, force: true });
  });

  const press = (action: object) =>
    service.ask("window_action", {
      profileId: "buyer",
      generation: app.views.at(-1)?.generation,
      action,
    });
  const untilState = (state: View["state"]) =>
    vi.waitFor(
      () => {
        if (app.views.at(-1)?.state !== state)
          throw new Error(`${app.views.at(-1)?.state} ${app.views.at(-1)?.problem}`);
      },
      { timeout: 10_000, interval: 10 },
    );
  return {
    app,
    world,
    startAgent,
    press,
    untilState,
    kill,
    removeJournal: () => rmSync(join(folder, "journal.sqlite")),
    lock: (reason = "locked") => {
      app.isLocked = true;
      approved.clear();
      return service.ask("invalidate", { profileId: "buyer", reason });
    },
    restart: async () => {
      service = startProcess();
      await begin();
    },
    /** The files, the address and the pause after an import. */
    setUp: async () => {
      await untilState("unconfigured");
      await press({ kind: "import" });
      await vi.waitFor(() => {
        if (!app.views.at(-1)?.accounts.length) throw new Error(app.views.at(-1)?.state);
      }, 10_000);
      await press({ kind: "choose_address", address: buyer });
      await untilState(isProven ? "ready" : "blocked");
      world.set({ now: world.get().now + 400 });
    },
  };
}

type Call = { name: string; arguments: Record<string, unknown> };

/** Signs exactly what the service has sent, so that a wrong field gives a signature that fits nothing. */
function sign({ name, arguments: input }: Call): Promise<Hex> {
  if (name === "cdp_evm_accounts_sign_message")
    return owner.signMessage({ message: input.message as string });
  const { EIP712Domain: _, ...types } = input.types as Record<string, never>;
  return owner.signTypedData({ ...input, types } as unknown as Parameters<
    typeof owner.signTypedData
  >[0]);
}
