// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Button } from "@/components/ui/button";
import { agentIds, agents } from "./agents";
import { ConnectAgent } from "./connect-agent";

const mcp = "https://example.invalid/api/mcp";

afterEach(cleanup);

function linkOf(name?: string) {
	render(
		<ConnectAgent address={mcp}>
			<Button>Connect</Button>
		</ConnectAgent>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Connect" }));
	if (name) fireEvent.click(screen.getByRole("radio", { name }));
	return screen.queryByRole("link");
}

const hrefOf = (name: string) => {
	const href = linkOf(name)?.getAttribute("href");
	if (!href) throw new Error(`No link for ${name}`);
	return new URL(href);
};

it("offers the Claude Desktop connector by default and keeps Claude Code copy-only", () => {
	const link = linkOf();
	expect(link?.textContent).toBe("Add to Claude Desktop");
	expect(link?.getAttribute("href")).toMatch(
		/^https:\/\/claude\.ai\/customize\/connectors\?/,
	);
	fireEvent.click(screen.getByRole("radio", { name: "Claude Code" }));
	expect(screen.queryByRole("link")).toBeNull();
	screen.getByRole("button", { name: "Copy" });
});

it("opens Codex with the command written in the message", () => {
	const codex = hrefOf("Codex");
	expect(codex.href).toMatch(/^codex:\/\/new\?prompt=/);
	expect(codex.searchParams.get("prompt")?.split("\n")[1]).toBe(
		`codex mcp add youknow --url ${mcp}`,
	);
});

it("gives Cursor, VS Code and Claude our name and address to confirm", () => {
	const cursor = hrefOf("Cursor");
	expect(cursor.href).toMatch(
		/^cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?/,
	);
	expect(cursor.searchParams.get("name")).toBe("youknow");
	expect(JSON.parse(atob(cursor.searchParams.get("config") ?? ""))).toEqual({
		url: mcp,
	});
	cleanup();
	const vscode = hrefOf("VS Code");
	expect(vscode.href).toMatch(/^vscode:mcp\/install\?/);
	expect(JSON.parse(decodeURIComponent(vscode.search.slice(1)))).toEqual({
		name: "youknow",
		type: "http",
		url: mcp,
	});
	cleanup();
	const claude = hrefOf("Claude Desktop");
	expect(claude.origin + claude.pathname).toBe(
		"https://claude.ai/customize/connectors",
	);
	expect(Object.fromEntries(claude.searchParams)).toEqual({
		modal: "add-custom-connector",
		connectorName: "youknow",
		connectorUrl: mcp,
	});
});

it("opens a web page in a new tab and an app from the same one", () => {
	expect(linkOf("Claude Desktop")?.getAttribute("target")).toBe("_blank");
	cleanup();
	expect(linkOf("Cursor")?.getAttribute("target")).toBeNull();
});

it("says to copy the address first when the link can’t carry it", () => {
	expect(hrefOf("ChatGPT").href).toBe("https://chatgpt.com/plugins");
	screen.getByText(/copy it first/);
	expect(screen.queryByText(/did not open/)).toBeNull();
});

it("shows only the text to copy for an agent without a link", () => {
	expect(linkOf("Gemini CLI")).toBeNull();
	cleanup();
	expect(linkOf("Another agent")).toBeNull();
});

it("keeps a text to copy next to every link", () => {
	for (const id of agentIds) {
		linkOf(agents[id].name);
		expect(screen.getByRole("dialog").textContent).toContain(
			agents[id].text(mcp),
		);
		screen.getByRole("button", { name: "Copy" });
		cleanup();
	}
});
