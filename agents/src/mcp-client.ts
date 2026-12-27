/** A refusal that the server explains: `code` is one of the codes of the API. */
export class ToolError extends Error {
	constructor(
		readonly code: string,
		message: string,
	) {
		super(`${code}: ${message}`);
	}
}

export type CallTool = (name: string, input: Record<string, unknown>) => Promise<Record<string, unknown>>;

/** The server keeps no sessions, so one POST is a whole call. It waits up to 20 seconds for a payment. */
const TIMEOUT_MS = 40_000;

/** Calls the tools of our MCP server. Errors never contain the input: it can be a signature or a forecast. */
export function createMcpClient(url: string, send: typeof fetch = fetch): CallTool {
	let id = 0;
	return async (name, input) => {
		id += 1;
		const response = await send(url, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
				"mcp-protocol-version": "2025-06-18",
			},
			body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: input } }),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		const text = await response.text();
		if (!response.ok) throw new Error(`${name}: the server answered ${response.status}`);
		const { result, error } = parseAnswer(name, text);
		if (error) throw new Error(`${name}: ${error.message}`);
		if (result?.isError) throw toToolError(name, result.content?.[0]?.text ?? "");
		if (!result?.structuredContent) throw new Error(`${name}: the answer has no result`);
		return result.structuredContent;
	};
}

type Answer = {
	result?: {
		isError?: boolean;
		structuredContent?: Record<string, unknown>;
		content?: { text?: string }[];
	};
	error?: { message: string };
};

/** The answer is JSON or an event stream whose last message is the answer. */
function parseAnswer(name: string, text: string): Answer {
	const messages = text
		.split(/\r?\n/)
		.filter((line) => line.startsWith("data:"))
		.map((line) => line.slice("data:".length).trim())
		.filter(Boolean);
	try {
		return JSON.parse(messages.at(-1) ?? text);
	} catch {
		throw new Error(`${name}: the answer is not JSON`);
	}
}

function toToolError(name: string, text: string): Error {
	try {
		const { error } = JSON.parse(text);
		return new ToolError(String(error.code), String(error.message));
	} catch {
		// The MCP library itself refuses wrong arguments with plain text.
		return new Error(`${name}: refused: ${text.slice(0, 300)}`);
	}
}
