import { createMcpHandler } from "mcp-handler";
import { beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { conflict } from "#/core/errors/app-error";
import { instructions } from "./endpoint";
import { registerTool } from "./register-tool";

const secret = "0x5ec2e7";
let logged: string[] = [];

beforeEach(() => {
	logged = [];
	const keep = (line: string) => void logged.push(line);
	vi.spyOn(console, "info").mockImplementation(keep);
	vi.spyOn(console, "error").mockImplementation(keep);
});

/** Calls a tool the way a client does and returns the raw answer. */
async function call(
	run: (input: { salt: string }) => unknown,
	checkRate: (headers: Headers, kind: string) => void = () => {},
) {
	const handle = createMcpHandler((server) =>
		registerTool(server, checkRate, {
			name: "trial",
			title: "Trial",
			description: "Only for this test",
			input: z.strictObject({ salt: z.string() }),
			output: z.object({ count: z.number() }),
			isReadOnly: true,
			run: run as () => { count: number },
		}),
	);
	const response = await handle(
		new Request("http://localhost/api/mcp", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
				"mcp-protocol-version": "2025-11-25",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/call",
				params: { name: "trial", arguments: { salt: secret } },
			}),
		}),
	);
	const text = await response.text();
	const data = text.match(/^data: (.+)$/m)?.[1] ?? text;
	return JSON.parse(data).result;
}

it("returns the result as text and as structured content", async () => {
	const result = await call(() => ({ count: 2 }));

	expect(result.structuredContent).toEqual({ count: 2 });
	expect(JSON.parse(result.content[0].text)).toEqual({ count: 2 });
	expect(logged).toHaveLength(1);
	expect(JSON.parse(logged[0] ?? "")).toMatchObject({
		event: "mcp.tool",
		tool: "trial",
		outcome: "ok",
	});
});

it("gives the agent the code and message of an expected refusal", async () => {
	const result = await call(() => {
		throw conflict("The round has started.", "rounds.started");
	});

	expect(result.isError).toBe(true);
	expect(JSON.parse(result.content[0].text)).toEqual({
		error: { code: "rounds.started", message: "The round has started." },
	});
	expect(logged.join()).toContain('"code":"rounds.started"');
});

it.each([
	[
		"an unexpected error",
		({ salt }: { salt: string }) => {
			throw new Error(`reveal(${salt}) reverted\n    at ${salt} (${salt}:1:1)`);
		},
	],
	[
		"a result that does not match the output",
		({ salt }: { salt: string }) => ({ count: salt }),
	],
])(
	"hides %s from the agent and the log, but not that it happened",
	async (_, run) => {
		const result = await call(run);
		const { error } = JSON.parse(result.content[0].text);

		expect(result.isError).toBe(true);
		expect(error.code).toBe("internal");
		expect(JSON.stringify(result)).not.toContain(secret);
		expect(logged).toHaveLength(1);
		expect(logged.join()).not.toContain(secret);
		const { errorId, outcome, places } = JSON.parse(logged[0] ?? "");
		expect(outcome).toBe("failed");
		expect(error.message).toContain(errorId);
		expect(places.length).toBeGreaterThan(0);
	},
);

it("keeps the server instructions within what Codex reads", () => {
	expect(instructions.length).toBeLessThanOrEqual(512);
});
