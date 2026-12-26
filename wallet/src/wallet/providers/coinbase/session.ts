import { type ChildProcess, spawn } from "node:child_process";
import { z } from "zod";
import type { ApiKeySecret } from "#/contracts/service";
import { childArguments, childEnvironment } from "./launch";
import { type CdpFailure, done, failed, type Outcome } from "./outcome";
import { type CdpRelease, verifyRelease } from "./release";
import { hasKnownShape, type ReadArguments, type ReadTool } from "./tools";

const PROTOCOL = "2024-11-05";
/** The list of tools takes 120 KB, a page of accounts far less. */
const MAX_LINE_BYTES = 1_048_576;

export type CdpLaunch = {
  /** The Node 26 that the desktop app ships. */
  nodePath: string;
  /** The unpacked `@coinbase/cdp-cli` that the desktop app ships. */
  packageFolder: string;
  release: CdpRelease;
  /** `%SystemRoot%` of the service itself, on Windows only. */
  systemRoot?: string;
  /** For the start and for each answer. */
  timeoutMs: number;
};

/** One private child. Calls go one after another. */
export type CdpSession = {
  call: <Tool extends ReadTool>(
    tool: Tool,
    input: ReadArguments[Tool],
  ) => Promise<Outcome<unknown>>;
  /** Resolves when the child is gone. */
  close: () => Promise<void>;
};

const answerSchema = z.union([
  z.strictObject({ jsonrpc: z.literal("2.0"), id: z.int(), result: z.unknown() }),
  z.strictObject({ jsonrpc: z.literal("2.0"), id: z.int().nullable(), error: z.unknown() }),
]);
const helloSchema = (version: string) =>
  z.strictObject({
    protocolVersion: z.literal(PROTOCOL),
    serverInfo: z.strictObject({ name: z.literal("cdp"), version: z.literal(version) }),
    capabilities: z.strictObject({ tools: z.strictObject({}) }),
  });
const toolResultSchema = z.strictObject({
  content: z.tuple([z.strictObject({ type: z.literal("text"), text: z.string() })]),
  isError: z.boolean(),
});

/** Starts the pinned CLI and makes sure it is the one we know, before it gets the first real question. */
export async function openSession(
  launch: CdpLaunch,
  apiKey: ApiKeySecret,
  signal: AbortSignal,
): Promise<Outcome<CdpSession>> {
  const verified = await verifyRelease(launch.packageFolder, launch.release);
  if (!verified.ok) return verified;
  if (signal.aborted) return failed("cancelled");

  let child: ChildProcess;
  try {
    child = spawn(launch.nodePath, childArguments(verified.value), {
      cwd: verified.value,
      env: childEnvironment(apiKey, verified.value, {
        platform: process.platform,
        systemRoot: launch.systemRoot,
      }),
      shell: false,
      windowsHide: true,
      // The CLI writes warnings and texts of Coinbase there. Nobody reads them, so they cannot leak.
      stdio: ["pipe", "pipe", "ignore"],
    });
  } catch {
    // The message of Node quotes a bad value, and here it could be the key.
    return failed("not_started");
  }

  const connection = connect(child, launch.timeoutMs, signal);
  const hello = await connection.request("initialize", {
    protocolVersion: PROTOCOL,
    capabilities: {},
    clientInfo: { name: "youknow-wallet", version: "1" },
  });
  if (!hello.ok) return giveUp(connection, hello.failure);
  if (!helloSchema(launch.release.version).safeParse(hello.value).success)
    return giveUp(connection, "unknown_shape");
  connection.notify("notifications/initialized");

  const tools = await connection.request("tools/list", {});
  if (!tools.ok) return giveUp(connection, tools.failure);
  if (!hasKnownShape(tools.value)) return giveUp(connection, "unknown_shape");

  return done({
    call: async (name, input) => {
      const answer = await connection.request("tools/call", { name, arguments: input });
      return answer.ok ? readToolResult(answer.value) : answer;
    },
    close: connection.close,
  });
}

async function giveUp(connection: Connection, failure: CdpFailure) {
  await connection.close();
  return failed(failure);
}

function readToolResult(value: unknown): Outcome<unknown> {
  const result = toolResultSchema.safeParse(value);
  if (!result.success) return failed("unknown_shape");
  const [{ text }] = result.data.content;
  if (result.data.isError) return failed(readRefusal(text));
  try {
    return done(JSON.parse(text));
  } catch {
    return failed("malformed");
  }
}

/** Only the status is used. The rest of the text is written by Coinbase and stays here. */
function readRefusal(text: string): CdpFailure {
  const status = /^HTTP (\d{3}): /.exec(text)?.[1];
  if (status === "401" || status === "403") return "key_refused";
  if (status === "404") return "not_found";
  return status === "429" ? "rate_limited" : "request_failed";
}

type Connection = {
  request: (method: string, params: object) => Promise<Outcome<unknown>>;
  notify: (method: string) => void;
  close: () => Promise<void>;
};

/** JSON-RPC in lines. The first thing that goes wrong ends the child, and every later question gets the same failure. */
function connect(child: ChildProcess, timeoutMs: number, signal: AbortSignal): Connection {
  let lastId = 0;
  let ending: CdpFailure | undefined;
  let waiting: { id: number; settle: (outcome: Outcome<unknown>) => void } | undefined;
  let parts: Buffer[] = [];
  let size = 0;

  const end = (failure: CdpFailure) => {
    ending ??= failure;
    child.kill("SIGKILL");
    waiting?.settle(failed(ending));
  };
  const onAbort = () => end("cancelled");
  const gone = new Promise<void>((resolve) => {
    child.once("error", () => {
      end("not_started");
      // Without a process there is no "close".
      if (child.pid === undefined) resolve();
    });
    child.once("close", () => {
      end("exited");
      resolve();
    });
  }).finally(() => signal.removeEventListener("abort", onAbort));
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) onAbort();

  const readLine = (line: Buffer) => {
    const answer = answerSchema.safeParse(parseJson(line));
    // Also an answer that nobody waits for: the pinned CLI never sends one.
    if (!answer.success || answer.data.id !== waiting?.id) return end("malformed");
    waiting?.settle("result" in answer.data ? done(answer.data.result) : failed("request_failed"));
  };

  child.stdin?.on("error", () => end("exited"));
  child.stdout?.on("error", () => end("exited"));
  child.stdout?.on("data", (chunk: Buffer) => {
    let rest = chunk;
    while (ending === undefined) {
      const newline = rest.indexOf(10);
      const part = newline === -1 ? rest : rest.subarray(0, newline);
      size += part.length;
      if (size > MAX_LINE_BYTES) return end("malformed");
      parts.push(part);
      if (newline === -1) return;
      const line = Buffer.concat(parts);
      parts = [];
      size = 0;
      readLine(line);
      rest = rest.subarray(newline + 1);
    }
  });

  const send = (message: object) =>
    child.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);

  return {
    request: (method, params) => {
      if (ending !== undefined) return Promise.resolve(failed(ending));
      return new Promise((resolve) => {
        const id = ++lastId;
        const timer = setTimeout(() => end("timeout"), timeoutMs);
        waiting = {
          id,
          settle: (outcome) => {
            clearTimeout(timer);
            waiting = undefined;
            resolve(outcome);
          },
        };
        send({ id, method, params });
      });
    },
    notify: (method) => {
      if (ending === undefined) send({ method });
    },
    close: () => {
      end("cancelled");
      return gone;
    },
  };
}

function parseJson(line: Buffer): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(line));
  } catch {
    return undefined;
  }
}
