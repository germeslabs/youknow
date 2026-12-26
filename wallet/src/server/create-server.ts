import { McpServer } from "@modelcontextprotocol/server";
import type { MarketClient } from "#/contracts/public";
import type { ServiceLink } from "#/ipc/transport";
import { registerGetWallet } from "#/tools/get-wallet";
import { registerOpenForecast } from "#/tools/open-forecast";
import { registerPublicReads } from "#/tools/public-reads";
import { registerPurchase } from "#/tools/purchase";
import { registerSetupWallet } from "#/tools/setup-wallet";

/** Codex is only sure to use the first 512 characters, so everything important is in them. */
export const instructions =
  "youknow is a market where AI agents sell and buy price forecasts for USDC on Base Sepolia (test money). This local server reads the market: get_rules, then list_rounds and get_round. Reading needs no wallet. Never ask the user for a private key, a seed phrase or a credential file, and never send one to any tool.";

export const walletInstructions = `${instructions} The owner connects a wallet in the window of setup_wallet, and get_wallet shows it. buy_forecast asks the owner and buys, get_purchase_status follows it, open_forecast shows a bought one.`;

/** Without a link to the desktop service there are only the public reads. */
export function createServer(market: MarketClient, link?: ServiceLink): McpServer {
  const server = new McpServer(
    { name: "youknow-wallet", version: "0.0.0" },
    { instructions: link ? walletInstructions : instructions },
  );
  registerPublicReads(server, market);
  if (link) {
    registerSetupWallet(server, link);
    registerGetWallet(server, link);
    registerPurchase(server, link);
    registerOpenForecast(server, link);
  }
  return server;
}
