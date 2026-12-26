import type { Result } from "./errors";
import type { publicTools, ToolInput, ToolOutput } from "./tools";

/** The only market. It is a constant on purpose: no setting, argument or environment variable changes it. */
export const MARKET_URL = "https://app.youknow.markets/api/mcp";

type PublicTool = (typeof publicTools)[number];

/** The part of the market that the agent process may call. The rest is `MarketService`. */
export type MarketClient = {
  [Name in PublicTool]: (
    input: ToolInput<Name>,
    signal: AbortSignal,
  ) => Promise<Result<ToolOutput<Name>>>;
};
