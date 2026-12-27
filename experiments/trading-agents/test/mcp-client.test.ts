import { expect, it } from "vitest";
import { createMcpClient } from "../src/mcp-client";

const answerWith = (text: string, status = 200) =>
	createMcpClient("https://example.com/mcp", async () => new Response(text, { status }));
const result = { structuredContent: { now: 5 } };

it("reads an answer as an event stream and as JSON", async () => {
	const message = JSON.stringify({ jsonrpc: "2.0", id: 1, result });
	expect(await answerWith(`event: message\ndata: ${message}\n\n`)("tool", {})).toEqual({ now: 5 });
	expect(await answerWith(message)("tool", {})).toEqual({ now: 5 });
});

it("gives the code of a refusal", async () => {
	const text = JSON.stringify({ error: { code: "payments.paused", message: "Later" } });
	const call = answerWith(JSON.stringify({ result: { isError: true, content: [{ text }] } }));
	await expect(call("tool", {})).rejects.toMatchObject({ code: "payments.paused" });
});

it("fails on a server error without repeating the input", async () => {
	await expect(answerWith("bad gateway", 502)("tool", { signature: "0x12" })).rejects.toThrow("tool: the server answered 502");
});
