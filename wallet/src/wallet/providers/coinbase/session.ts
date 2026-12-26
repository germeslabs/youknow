import { z } from "zod";
import type { Result } from "#/contracts/public";
import type { ProfileKey } from "#/contracts/service";
import { type CdpFailure, done, failed, type Outcome } from "./outcome";
import { hasKnownShape, type ReadArguments, type ReadTool } from "./tools";

const PROTOCOL = "2024-11-05";
const CLI_VERSION = "2.0.182";

/**
 * A running Coinbase CLI, seen through the desktop host. The host is Rust: it starts the process, gives it the API key and
 * lets only the approved reads through. This side never sees a credential.
 */
export type CdpConnection = {
  /** One JSON-RPC message, and the one line that answers it. Undefined for a notification. */
  exchange: (message: string) => Promise<Outcome<string | undefined>>;
  /** Resolves when the process is gone. */
  close: () => Promise<void>;
};
export type CdpHost = {
  /** Also for a staged profile. Refuses with the codes of the credential store. */
  openForReading: (profile: ProfileKey) => Promise<Result<CdpConnection>>;
};

/** Calls go one after another. */
export type CdpSession = {
  call: <Tool extends ReadTool>(
    tool: Tool,
    input: ReadArguments[Tool],
  ) => Promise<Outcome<unknown>>;
};

const answerSchema = z.union([
  z.strictObject({ jsonrpc: z.literal("2.0"), id: z.int(), result: z.unknown() }),
  z.strictObject({ jsonrpc: z.literal("2.0"), id: z.int(), error: z.unknown() }),
]);
const helloSchema = z.strictObject({
  protocolVersion: z.literal(PROTOCOL),
  serverInfo: z.strictObject({ name: z.literal("cdp"), version: z.literal(CLI_VERSION) }),
  capabilities: z.strictObject({ tools: z.strictObject({}) }),
});
const toolResultSchema = z.strictObject({
  content: z.tuple([z.strictObject({ type: z.literal("text"), text: z.string() })]),
  isError: z.boolean(),
});

/** Makes sure that this is the CLI we know, before it gets the first real question. */
export async function openSession(
  { exchange }: Pick<CdpConnection, "exchange">,
  signal: AbortSignal,
): Promise<Outcome<CdpSession>> {
  let lastId = 0;

  async function request(method: string, params: object): Promise<Outcome<unknown>> {
    const id = ++lastId;
    const answer = await orCancelled(
      exchange(JSON.stringify({ jsonrpc: "2.0", id, method, params })),
      signal,
    );
    if (!answer.ok) return answer;
    const message = answerSchema.safeParse(parseJson(answer.value));
    if (!message.success || message.data.id !== id) return failed("malformed");
    return "result" in message.data ? done(message.data.result) : failed("request_failed");
  }

  const hello = await request("initialize", {
    protocolVersion: PROTOCOL,
    capabilities: {},
    clientInfo: { name: "youknow-wallet", version: "1" },
  });
  if (!hello.ok) return hello;
  if (!helloSchema.safeParse(hello.value).success) return failed("unknown_shape");
  const noted = await orCancelled(
    exchange(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })),
    signal,
  );
  if (!noted.ok) return noted;

  const tools = await request("tools/list", {});
  if (!tools.ok) return tools;
  if (!hasKnownShape(tools.value)) return failed("unknown_shape");

  return done({
    call: async (name, input) => {
      const answer = await request("tools/call", { name, arguments: input });
      return answer.ok ? readToolResult(answer.value) : answer;
    },
  });
}

function readToolResult(value: unknown): Outcome<unknown> {
  const result = toolResultSchema.safeParse(value);
  if (!result.success) return failed("unknown_shape");
  const [{ text }] = result.data.content;
  if (result.data.isError) return failed(readRefusal(text));
  const content = parseJson(text);
  return content === undefined ? failed("malformed") : done(content);
}

/** Only the status is used. The rest of the text is written by Coinbase and stays here. */
function readRefusal(text: string): CdpFailure {
  const status = /^HTTP (\d{3}): /.exec(text)?.[1];
  if (status === "401" || status === "403") return "key_refused";
  if (status === "404") return "not_found";
  return status === "429" ? "rate_limited" : "request_failed";
}

/** The caller closes the connection after this, and that stops the process. */
export function orCancelled<Value>(
  work: Promise<Outcome<Value>>,
  signal: AbortSignal,
): Promise<Outcome<Value>> {
  if (signal.aborted) return Promise.resolve(failed("cancelled"));
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(failed("cancelled"));
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

function parseJson(text: string | undefined): unknown {
  try {
    return text === undefined ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}
