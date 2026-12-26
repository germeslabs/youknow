import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { readLaunch, serviceAddress } from "#/config/launch";
import { connectLocal, createServiceLink } from "#/ipc/transport";
import { createMarketClient } from "#/market/public/market-client";
import { createServer } from "./create-server";

/**
 * The process that an agent client starts over stdio. Stdout carries only MCP messages. When the client closes stdin,
 * the library cancels the open calls, nothing keeps the process alive, and it ends.
 */
const market = createMarketClient();
const launch = readLaunch(process.argv.slice(2));
const link = launch && createServiceLink(launch, () => connectLocal(serviceAddress(launch)));
// An open question to the service would keep the process alive until its timeout.
process.stdin.once("close", () => link?.close());

serveStdio(() => createServer(market, link), {
  // The text of an error can quote a message of the client.
  onerror: () => process.stderr.write(`${JSON.stringify({ event: "transport_error" })}\n`),
});
