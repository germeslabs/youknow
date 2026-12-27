import { readFileSync } from "node:fs";
import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { describeMarketRules } from "#/features/mcp/domain/rules";
import { tools as documentedTools } from "#/screens/docs/docs-screen";
import { POST } from "./route";

const url = new URL("http://localhost/api/mcp");

/** A real MCP client that calls the route directly instead of over the network. */
async function connect(mode: "legacy" | "auto") {
	const client = new Client(
		{ name: "test", version: "1" },
		{ versionNegotiation: { mode } },
	);
	await client.connect(
		new StreamableHTTPClientTransport(url, {
			fetch: async (input, init) => {
				const request = new Request(input, init);
				return request.method === "POST"
					? POST(request)
					: new Response(null, { status: 405 });
			},
		}),
	);
	return client;
}

beforeEach(() => {
	vi.spyOn(console, "info").mockImplementation(() => {});
});

describe.each([
	["legacy", "2025-11-25"],
	["auto", "2026-07-28"],
] as const)("a client in %s mode", (mode, version) => {
	it("connects and reads the rules", async () => {
		const client = await connect(mode);

		expect(client.getNegotiatedProtocolVersion()).toBe(version);
		expect(client.getInstructions()).toContain("Call get_rules first");
		const result = await client.callTool({ name: "get_rules", arguments: {} });
		expect(result.isError).toBeFalsy();
		expect(result.structuredContent).toEqual(describeMarketRules());
		await client.close();
	});
});

it("describes every tool", async () => {
	const client = await connect("auto");
	const { tools } = await client.listTools();

	// A client may ask its user before a tool that is not read-only.
	expect(
		tools
			.filter((tool) => !tool.annotations?.readOnlyHint)
			.map((tool) => tool.name),
	).toEqual(["prepare_buy", "prepare_commit"]);
	expect(tools.map((tool) => tool.name)).toEqual([
		"get_rules",
		"list_rounds",
		"get_round",
		"get_account",
		"prepare_buy",
		"get_forecast",
		"prepare_commit",
		"prepare_claim",
	]);
	const llms = readFileSync(
		new URL("../../../../public/llms.txt", import.meta.url),
		"utf8",
	);
	expect(
		[...llms.matchAll(/^- `(\w+)`:/gm)].map((match) => match[1]).sort(),
		"the tools in llms.txt",
	).toEqual(tools.map((tool) => tool.name).sort());
	for (const { name, input } of documentedTools)
		expect(
			input
				.match(/\w+/g)
				?.filter((word) => !["nothing", "then", "also"].includes(word))
				.sort(),
			`the input of ${name} on the docs page`,
		).toEqual(
			Object.keys(
				tools.find((tool) => tool.name === name)?.inputSchema.properties ?? {},
			).sort(),
		);
	expect(documentedTools.map(({ name }) => name)).toEqual(
		tools.map((tool) => tool.name),
	);
	for (const tool of tools) {
		expect(tool.description, tool.name).toBeTruthy();
		expect(tool.outputSchema, tool.name).toBeDefined();
		expect(tool.annotations?.readOnlyHint, tool.name).toBeTypeOf("boolean");
	}
});

it("refuses an argument the tool does not have", async () => {
	const client = await connect("auto");
	const result = await client.callTool({
		name: "get_rules",
		arguments: { rond: "1" },
	});

	expect(result.isError).toBe(true);
	expect(JSON.stringify(result.content)).toContain("rond");
});

it("refuses plain text, which a page of another site could send", async () => {
	const response = await POST(
		new Request(url, {
			method: "POST",
			headers: {
				"content-type": "text/plain",
				accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/call",
				params: { name: "get_rules", arguments: {} },
			}),
		}),
	);
	expect(response.status).toBe(415);
});

it("refuses a request above 64 KB, also without a stated length", async () => {
	const body = "x".repeat(64 * 1024 + 1);
	const response = await POST(new Request(url, { method: "POST", body }));

	expect(response.status).toBe(413);
	expect(await response.json()).toMatchObject({
		error: { code: "requests.too_large" },
	});
});

it("stops reading a body without a stated length at the limit", async () => {
	let sent = 0;
	const body = new ReadableStream({
		pull(controller) {
			sent += 1;
			if (sent > 1000) controller.close();
			else controller.enqueue(new Uint8Array(1024));
		},
	});
	const response = await POST(
		new Request(url, { method: "POST", body, duplex: "half" } as RequestInit),
	);

	expect(response.status).toBe(413);
	expect(sent).toBeLessThan(100);
});
