import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import {
  describeError,
  type MarketClient,
  type publicTools,
  refuse,
  toolContracts,
  type ToolInput,
} from "#/contracts/public";

type PublicTool = (typeof publicTools)[number];

const texts: Record<PublicTool, { title: string; description: string }> = {
  get_rules: {
    title: "Rules of the market",
    description:
      "Explains how youknow rounds, scores, payments and risks work. Call it before the user decides about a forecast, and tell them what they can lose. The text is about the whole market: tools it names that you do not see here belong to the market's own server.",
  },
  list_rounds: {
    title: "Find rounds",
    description:
      "Lists rounds, the newest first. Without phase it shows open rounds, where forecasts are on sale, and live ones. asset is a symbol such as ETH or SOL. The list ends only when nextCursor is null: pass it as cursor for the next page. Times are Unix seconds. A warning means that the data is old or incomplete. See the forecasts of a round with get_round.",
  },
  get_round: {
    title: "See a round and its forecasts",
    description:
      "Shows one round with its entries: the price, the copies left, whether an entry is for sale and the past results of its seller. Pass round exactly as list_rounds returns it. Prices are USDC base units: 1000000 is 1 USDC. Probabilities, accuracy and confidence are basis points. A short history proves little. testWallet marks our own test sellers, whose forecasts a script makes.",
  },
};

/** The reads that need no wallet and no desktop app. Each is declared here, never copied from the market's own list. */
export function registerPublicReads(server: McpServer, market: MarketClient): void {
  const register = <Name extends PublicTool>(name: Name) => {
    const run = async (input: ToolInput<Name>, context: ServerContext) => {
      const startedAt = performance.now();
      const result = await market[name](input, context.mcpReq.signal).catch(() =>
        refuse("internal"),
      );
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
        ...texts[name],
        inputSchema: input,
        outputSchema: output,
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      // The library derives this type from the schema, which it cannot do for a schema that is still generic.
      run as never,
    );
  };

  register("get_rules");
  register("list_rounds");
  register("get_round");
}

/** Stdout belongs to MCP. Arguments, answers and error texts are never logged. */
function logCall(tool: PublicTool, outcome: string, startedAt: number): void {
  const ms = Math.round(performance.now() - startedAt);
  process.stderr.write(`${JSON.stringify({ event: "tool", tool, outcome, ms })}\n`);
}
