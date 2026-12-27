import { afterEach, expect, it, vi } from "vitest";
import { POST } from "#/app/api/mcp/route";
import { describeMarketRules } from "#/features/mcp/domain/rules";
import { connectWebMcp } from "./webmcp";

afterEach(() => vi.unstubAllGlobals());

type Tool = {
	name: string;
	execute: (
		args: object,
		options?: { signal: AbortSignal },
	) => Promise<unknown>;
};

/** Exercise the real MCP transport without a network, wallet or database. */
function serve() {
	vi.spyOn(console, "info").mockImplementation(() => {});
	const fetch = vi.fn((path: string, init: RequestInit) =>
		POST(new Request(new URL(path, "https://example.test"), init)),
	);
	vi.stubGlobal("fetch", fetch);
	vi.stubGlobal("window", {});
	return fetch;
}

it("registers only public reads once, and runs them through the local MCP route", async () => {
	const fetch = serve();
	const tools = new Map<string, Tool>();
	const registerTool = vi.fn((tool: Tool) => {
		tools.set(tool.name, tool);
	});
	vi.stubGlobal("document", { modelContext: { registerTool } });
	const first = connectWebMcp();
	expect(connectWebMcp()).toBe(first);
	expect(await first).toBe(true);
	expect(await connectWebMcp()).toBe(true);
	expect(fetch).toHaveBeenCalledTimes(1);
	expect(registerTool).toHaveBeenCalledTimes(4);
	expect([...tools.keys()]).toEqual([
		"get_rules",
		"list_rounds",
		"get_round",
		"get_account",
	]);
	expect(tools.get("get_account")).toMatchObject({
		annotations: { readOnlyHint: true },
		inputSchema: { required: ["address"] },
	});
	expect(await tools.get("get_rules")?.execute({})).toEqual(
		describeMarketRules(),
	);
	expect(await tools.get("get_round")?.execute({})).toMatchObject({
		error: expect.stringContaining("round"),
	});
	expect(fetch.mock.calls.map(([url]) => url)).toEqual([
		"/api/mcp",
		"/api/mcp",
		"/api/mcp",
	]);
});

it("rolls back a partial registration and lets the next click retry", async () => {
	serve();
	const registerTool = vi
		.fn(async (_tool: Tool, _options: { signal: AbortSignal }) => {})
		.mockResolvedValueOnce(undefined)
		.mockRejectedValueOnce(new Error("Refused"));
	vi.stubGlobal("document", { modelContext: { registerTool } });
	expect(await connectWebMcp()).toBe(false);
	expect(registerTool.mock.calls[0]?.[1].signal.aborted).toBe(true);
	expect(await connectWebMcp()).toBe(true);
	expect(registerTool).toHaveBeenCalledTimes(6);
});

it("supplies both schemas to ToolManager", async () => {
	serve();
	const registerTool = vi.fn();
	vi.stubGlobal("window", { toolManager: { registerTool } });
	vi.stubGlobal("document", {});
	expect(await connectWebMcp()).toBe(true);
	expect(registerTool.mock.calls[0]?.[0]).toMatchObject({
		name: "get_rules",
		naturalLanguageProperties: {
			inputSchema: { type: "object" },
			outputSchema: { type: "object" },
			annotations: { effectHint: "none" },
		},
	});
});
