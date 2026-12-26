import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createMarketClient } from "#/market/public/market-client";
import { createServer } from "./create-server";

/**
 * The process that an agent client starts over stdio. Stdout carries only MCP messages. When the client closes stdin,
 * the library cancels the open calls, nothing keeps the process alive, and it ends.
 */
const market = createMarketClient();

serveStdio(() => createServer(market), {
  // The text of an error can quote a message of the client.
  onerror: () => process.stderr.write(`${JSON.stringify({ event: "transport_error" })}\n`),
});
