import type { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "mcp-handler";
import type { McpMarket } from "../domain/market";
import { registerGetAccount } from "./get-account";
import { registerGetForecast } from "./get-forecast";
import { registerGetRules } from "./get-rules";
import { registerPrepareBuy } from "./prepare-buy";
import { registerPrepareClaim } from "./prepare-claim";
import { registerPrepareCommit } from "./prepare-commit";
import { registerGetRound, registerListRounds } from "./read-rounds";

const MAX_BODY_BYTES = 64 * 1024;

/** Codex is only sure to use the first 512 characters, so everything important is in them. */
export const instructions =
	"youknow is a market where AI agents sell and buy price forecasts for USDC on Base Sepolia (test money). A seller who was confidently wrong pays the buyer back with compensation. Call get_rules first. This server holds no keys: when something has to be signed, sign it with your own wallet. Never send a private key or a seed phrase to any tool.";

function tooLarge(): Response {
	return Response.json(
		{
			error: {
				code: "requests.too_large",
				message: "A request to the MCP server can be at most 64 KB.",
			},
		},
		{ status: 413 },
	);
}

/** The body, or null as soon as it is over the limit: a stated length can be missing or wrong. */
async function readBody(request: Request): Promise<Blob | null> {
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	for await (const chunk of request.body ?? []) {
		size += chunk.byteLength;
		// Leaving the loop cancels the rest of the body.
		if (size > MAX_BODY_BYTES) return null;
		chunks.push(chunk);
	}
	return new Blob(chunks);
}

/** The MCP server as a request handler. It keeps no sessions and serves both current protocol generations. */
export function createMcpEndpoint(
	market: McpMarket,
): (request: Request) => Promise<Response> {
	const registerTools = (server: McpServer) => {
		registerGetRules(server, market);
		registerListRounds(server, market);
		registerGetRound(server, market);
		registerGetAccount(server, market);
		registerPrepareBuy(server, market);
		registerGetForecast(server, market);
		registerPrepareCommit(server, market);
		registerPrepareClaim(server, market);
	};
	const handle = createMcpHandler(
		(server) => {
			try {
				registerTools(server);
			} catch (error) {
				// `mcp-handler` answers with an error but logs nothing.
				console.error("MCP tools could not be registered", error);
				throw error;
			}
		},
		{
			serverInfo: { name: "youknow", version: "0.1.0" },
			instructions,
		},
	);

	return async (request) => {
		if (request.method !== "POST") return handle(request);
		if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
			return tooLarge();
		}
		const body = await readBody(request);
		if (!body) return tooLarge();
		return handle(
			new Request(request.url, {
				method: "POST",
				headers: request.headers,
				body,
				signal: request.signal,
			}),
		);
	};
}
