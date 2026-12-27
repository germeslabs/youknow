import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { z } from "./wallet/node_modules/zod/index.js";

/**
 * Stands for the model of Codex and Claude Code, on this computer and without an account. It asks for the planned tools
 * one after the other and keeps all that a client sends, so a test sees exactly what a real model would have seen.
 * It decides nothing itself: a session with it is no evidence of how a real agent behaves.
 */
export type Call = {
  tool: string;
  input?: (results: readonly string[]) => object;
  /** What happens on the computer before this call, while the session goes on. */
  before?: () => Promise<unknown>;
};

/** What is needed of a request in the format of Anthropic (`messages`) or of OpenAI (`input`). */
const text = z.union([z.string(), z.array(z.looseObject({ text: z.string().optional() }))]);
const offered = z.looseObject({
  type: z.string().optional(),
  name: z.string().optional(),
  tools: z.array(z.any()).optional(),
});
const requestSchema = z.looseObject({
  tools: z.array(offered).optional(),
  messages: z.array(z.looseObject({ content: z.union([z.string(), z.array(z.any())]) })).optional(),
  input: z
    .array(
      z.looseObject({
        type: z.string().optional(),
        tools: z.array(offered).optional(),
        output: text.optional(),
      }),
    )
    .optional(),
});
type Request = z.infer<typeof requestSchema>;
type Block = { type?: string; tool_use_id?: string; content?: unknown };
/** Marks our own calls of the search for tools, whose answers are no answers of the wallet. */
const searching = "acceptance_search";

const joined = (value: z.infer<typeof text>) =>
  typeof value === "string" ? value : value.map((part) => part.text ?? "").join("\n");

function resultsOf({ messages, input }: Request): string[] {
  if (input) return input.flatMap(({ output }) => (output === undefined ? [] : [joined(output)]));
  const blocks = (messages ?? []).flatMap(({ content }) =>
    typeof content === "string" ? [] : (content as Block[]),
  );
  return blocks
    .filter(({ type, tool_use_id: id }) => type === "tool_result" && !id?.includes(searching))
    .map(({ content }) => joined(text.parse(content)));
}

type Tool = { name: string; namespace?: string };
/** Codex groups the tools of a server under its name, Claude Code writes that name before each tool. */
function walletTools({ tools = [], input = [] }: Request): Map<string, Tool> {
  const prefix = "mcp__youknow__";
  return new Map(
    // Codex adds the tools that a search has found to the conversation.
    [...tools, ...input.flatMap((item) => item.tools ?? [])].flatMap(
      ({ name = "", tools: inner }): [string, Tool][] => {
        if (name.startsWith(prefix)) return [[name.slice(prefix.length), { name }]];
        if (name !== "mcp__youknow" || !inner) return [];
        const names = inner.map((tool) => offered.parse(tool).name ?? "");
        return names.map((own) => [own, { name: own, namespace: name }]);
      },
    ),
  );
}
/** Both clients may only name the server first and describe its tools after a search, as they do here. */
const search = { name: "ToolSearch" };
const mustSearch = (request: Request) => {
  const written = JSON.stringify(request);
  return (
    request.tools?.some(({ name, type }) => name === search.name || type === "tool_search") &&
    written.includes("mcp__youknow") &&
    !written.includes(searching)
  );
};

/** The events of one answer: a call of a tool or the last words. */
const anthropic = (id: string, tool: Tool | undefined, input: object) => [
  {
    type: "message_start",
    message: {
      id,
      type: "message",
      role: "assistant",
      model: "acceptance",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  },
  {
    type: "content_block_start",
    index: 0,
    content_block: tool
      ? { type: "tool_use", id: `toolu_${id}`, name: tool.name, input: {} }
      : { type: "text", text: "" },
  },
  {
    type: "content_block_delta",
    index: 0,
    delta: tool
      ? { type: "input_json_delta", partial_json: JSON.stringify(input) }
      : { type: "text_delta", text: "Finished." },
  },
  { type: "content_block_stop", index: 0 },
  {
    type: "message_delta",
    delta: { stop_reason: tool ? "tool_use" : "end_turn", stop_sequence: null },
    usage: { output_tokens: 1 },
  },
  { type: "message_stop" },
];
const openai = (id: string, tool: Tool | undefined, input: object) => {
  const found = tool === search && {
    type: "tool_search_call",
    call_id: `call_${id}`,
    execution: "client",
    status: "completed",
    arguments: input,
  };
  const item =
    found ||
    (tool
      ? {
          type: "function_call",
          id: `fc_${id}`,
          call_id: `call_${id}`,
          name: tool.name,
          ...(tool.namespace && { namespace: tool.namespace }),
          arguments: JSON.stringify(input),
        }
      : {
          type: "message",
          id: `msg_${id}`,
          role: "assistant",
          content: [{ type: "output_text", text: "Finished." }],
        });
  const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2 };
  return [
    { type: "response.created", response: { id } },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { id, usage } },
  ];
};

export async function startModel() {
  let plan: readonly Call[] = [];
  const sent: string[] = [];
  let askedAt: number | undefined;
  let tools = new Set<string>();
  let results: string[] = [];
  let count = 0;

  async function answer(incoming: IncomingMessage, response: ServerResponse) {
    if (incoming.method !== "POST") return void response.writeHead(404).end();
    const body = await json(incoming);
    askedAt ??= Date.now();
    sent.push(JSON.stringify(body));
    const { success, data } = requestSchema.safeParse(body);
    if (!success || !(data.messages || data.input)) return void response.writeHead(404).end();

    const own = walletTools(data);
    count += 1;
    let id = `acceptance_${count}`;
    let tool: Tool | undefined;
    let input = {};
    if (own.size > 0) {
      tools = new Set([...tools, ...own.keys()]);
      results = resultsOf(data);
      const next = plan[results.length];
      try {
        await next?.before?.();
        input = next?.input?.(results) ?? {};
        tool = next && own.get(next.tool);
      } catch (error) {
        // The session ends here, and the test sees too few results. An error would make the client repeat it for long.
        process.stderr.write(`No next call: ${String(error)}\n`);
      }
    } else if (mustSearch(data)) {
      id = `${searching}_${count}`;
      tool = search;
      input = data.input ? { query: "youknow", limit: 50 } : { query: "+youknow", max_results: 50 };
    }
    // Else the client asks for something of its own, such as a title of the session.
    const write = data.input ? openai : anthropic;
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const event of write(id, tool, input))
      response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    response.end();
  }

  const server = createServer((incoming, response) => {
    answer(incoming, response).catch((error: unknown) => {
      process.stderr.write(`The stand-in for the model failed: ${String(error)}\n`);
      response.destroy();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** The calls of the next session. */
    plan(calls: readonly Call[]) {
      plan = calls;
      askedAt = undefined;
      tools = new Set();
      results = [];
    },
    /** What the last session was offered and what its calls answered, as the model got it. */
    seen: () => ({ tools: [...tools].toSorted(), results }),
    /** When the last session sent its first request, in milliseconds. */
    askedAt: () => askedAt,
    /** Every request of all sessions. */
    sent,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
