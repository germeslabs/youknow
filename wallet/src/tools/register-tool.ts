import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import {
  describeError,
  refuse,
  type Result,
  toolContracts,
  type ToolInput,
  type ToolName,
  type ToolOutput,
  type WalletTool,
} from "#/contracts/public";
import type { IpcPayload } from "#/ipc";
import type { ServiceLink } from "#/ipc/transport";

export type ToolText = { title: string; description: string };

type Hints = {
  readOnlyHint: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
};

/** Every tool of the local server goes through here, so that all refuse in the same form and log the same little. */
export function registerTool<Name extends ToolName>(
  server: McpServer,
  name: Name,
  { text, hints }: { text: ToolText; hints: Hints },
  call: (input: ToolInput<Name>, signal: AbortSignal) => Promise<Result<ToolOutput<Name>>>,
): void {
  const run = async (input: ToolInput<Name>, context: ServerContext) => {
    const startedAt = performance.now();
    const result = await call(input, context.mcpReq.signal).catch(() => refuse("internal"));
    logCall(name, result.ok ? "ok" : result.error.code, startedAt);
    if (!result.ok)
      return {
        isError: true,
        content: [{ type: "text" as const, text: JSON.stringify(describeError(result.error)) }],
      };
    return {
      structuredContent: result.value as Record<string, unknown>,
      // Some clients show the model only the text, some only the structured content.
      content: [{ type: "text" as const, text: JSON.stringify(result.value) }],
    };
  };
  const { input, output } = toolContracts[name];
  server.registerTool(
    name,
    {
      ...text,
      inputSchema: input,
      outputSchema: output,
      annotations: { ...hints, openWorldHint: false },
    },
    // The library derives this type from the schema, which it cannot do for a schema that is still generic.
    run as never,
  );
}

/** A tool that the desktop service answers. The agent process adds nothing to the question or the answer. */
export function registerWalletTool<Name extends WalletTool>(
  server: McpServer,
  link: ServiceLink,
  name: Name,
  about: { text: ToolText; hints: Hints },
): void {
  registerTool(
    server,
    name,
    about,
    (input, signal) =>
      link.call(name, input as IpcPayload<Name>, signal) as Promise<Result<ToolOutput<Name>>>,
  );
}

/** Stdout belongs to MCP. Arguments, answers and error texts are never logged. */
function logCall(tool: ToolName, outcome: string, startedAt: number): void {
  const ms = Math.round(performance.now() - startedAt);
  process.stderr.write(`${JSON.stringify({ event: "tool", tool, outcome, ms })}\n`);
}
