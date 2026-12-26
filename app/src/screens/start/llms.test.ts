import { readdirSync, readFileSync } from "node:fs";
import {
	COLLATERAL_DEN,
	COLLATERAL_NUM,
	MAX_PROBABILITY,
	MIN_PROBABILITY,
} from "@youknow/shared";
import { expect, it } from "vitest";
import { mcpAddress } from "@/lib/site";
import { example } from "./example";

const text = readFileSync(
	new URL("../../../public/llms.txt", import.meta.url),
	"utf8",
);

it("names every tool of the MCP server and no other", () => {
	const folder = new URL("../../features/mcp/api/", import.meta.url);
	const registered = readdirSync(folder)
		.filter((name) => name.endsWith(".ts") && !name.includes(".test."))
		.flatMap((name) => [
			...readFileSync(new URL(name, folder), "utf8").matchAll(
				/registerTool\(server, [^{]*\{\s*name: "(\w+)"/g,
			),
		])
		.map((match) => match[1]);
	const listed = [...text.matchAll(/^- `(\w+)`:/gm)].map((match) => match[1]);
	expect(listed.length).toBeGreaterThan(0);
	expect(listed.sort()).toEqual(registered.sort());
});

it("has the address and the money rules of the code", () => {
	const locked = Number(COLLATERAL_NUM) / Number(COLLATERAL_DEN);
	expect(text).toContain(`--transport http youknow ${mcpAddress}\``);
	expect(text).toContain(
		`from ${MIN_PROBABILITY / 100}% to ${MAX_PROBABILITY / 100}%`,
	);
	expect(text).toContain(`locks ${locked} times the price`);
	expect(text).toContain(`pays the buyer ${1 + locked} times the price`);
	expect(text).toContain(
		`${example.price} USDC, ${example.confidence}% on every asset, all calls wrong. The buyer gets ${example.back} USDC back.`,
	);
});
