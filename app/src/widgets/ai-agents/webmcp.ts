/** Only public market data. Even other read-only tools can ask for a signature. */
const names = ["get_rules", "list_rounds", "get_round", "get_account"] as const;
type Name = (typeof names)[number];

type MarketTool = {
	name: string;
	description: string;
	inputSchema: object;
	outputSchema: object;
	annotations?: { readOnlyHint?: boolean };
};

type BrowserTool = {
	name: Name;
	execute: (
		args: object,
		options?: { signal?: AbortSignal },
	) => Promise<unknown>;
};

type Registry = {
	registerTool: (
		tool: BrowserTool,
		options: { signal: AbortSignal },
	) => void | Promise<void>;
};

const version = "2026-07-28";

/** The stateless JSON transport of our own /api/mcp. Keep the server SDK out of the browser bundle. */
async function request(
	signal: AbortSignal,
	call?: { name: Name; arguments: object },
) {
	const method = call ? "tools/call" : "tools/list";
	const id = crypto.randomUUID();
	const response = await fetch("/api/mcp", {
		method: "POST",
		signal,
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			"MCP-Protocol-Version": version,
			"MCP-Method": method,
			...(call && { "MCP-Name": call.name }),
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method,
			params: {
				...call,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": version,
					"io.modelcontextprotocol/clientInfo": {
						name: "youknow-webmcp",
						version: "1",
					},
					"io.modelcontextprotocol/clientCapabilities": {},
				},
			},
		}),
	});
	if (!response.ok) throw new Error("Market unavailable");
	const message = await response.json();
	if (message.id !== id || !message.result)
		throw new Error("Invalid market response");
	return message.result;
}

async function register(registry: Registry, isManager: boolean) {
	const controller = new AbortController();
	const { signal } = controller;
	try {
		const { tools }: { tools: MarketTool[] } = await request(
			AbortSignal.timeout(8000),
		);
		for (const name of names) {
			const tool = tools.find((item) => item.name === name);
			if (tool?.annotations?.readOnlyHint !== true)
				throw new Error("Missing read-only tool");
			const { description, inputSchema, outputSchema } = tool;
			const definition: BrowserTool = {
				name,
				// Chrome's modelContext uses top-level fields. ToolManager groups the schemas.
				...(isManager
					? {
							naturalLanguageProperties: {
								description,
								inputSchema,
								outputSchema,
								annotations: { effectHint: "none" },
							},
						}
					: { description, inputSchema, annotations: { readOnlyHint: true } }),
				async execute(args, options) {
					const signals = [signal, AbortSignal.timeout(30000)];
					if (options?.signal) signals.push(options.signal);
					try {
						const result = await request(AbortSignal.any(signals), {
							name,
							arguments: args,
						});
						return (
							result.structuredContent ?? {
								error: result.content?.[0]?.text ?? "Market request failed",
							}
						);
					} catch {
						return { error: "Could not read the market. Try again." };
					}
				},
			};
			await registry.registerTool(definition, { signal });
		}
		return true;
	} catch {
		// A failure on a later tool must also remove the earlier ones.
		controller.abort();
		return false;
	}
}

// Registration belongs to this document. Closing the dialog must leave the tools usable.
const registrations = new WeakMap<Registry, Promise<boolean>>();

export function connectWebMcp(): Promise<boolean> | null {
	const manager = (window as Window & { toolManager?: Registry }).toolManager;
	const registry = [
		(document as Document & { modelContext?: Registry }).modelContext,
		manager,
		(navigator as Navigator & { modelContext?: Registry }).modelContext,
	].find((candidate) => typeof candidate?.registerTool === "function");
	if (!registry) return null;
	const existing = registrations.get(registry);
	if (existing) return existing;
	const pending = register(registry, registry === manager).then((ready) => {
		if (!ready) registrations.delete(registry);
		return ready;
	});
	registrations.set(registry, pending);
	return pending;
}
