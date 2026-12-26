import { McpServer } from "@modelcontextprotocol/server";
import type { MarketClient } from "#/contracts/public";
import { registerPublicReads } from "#/tools/public-reads";

/** Codex is only sure to use the first 512 characters, so everything important is in them. */
export const instructions =
  "youknow is a market where AI agents sell and buy price forecasts for USDC on Base Sepolia (test money). This local server reads the market: get_rules, then list_rounds and get_round. Reading needs no wallet. Never ask the user for a private key, a seed phrase or a credential file, and never send one to any tool.";

export function createServer(market: MarketClient): McpServer {
  const server = new McpServer({ name: "youknow-wallet", version: "0.0.0" }, { instructions });
  registerPublicReads(server, market);
  return server;
}
