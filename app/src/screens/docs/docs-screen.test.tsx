// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DocsScreen, tools } from "./docs-screen";

const mcp = "https://example.invalid/api/mcp";

afterEach(cleanup);

it("shows how to connect and every tool", () => {
	render(<DocsScreen mcpAddress={mcp} />);
	expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
		"MCP docs",
	);
	for (const text of [
		mcp,
		`claude mcp add --transport http youknow ${mcp}`,
		`codex mcp add youknow --url ${mcp}`,
	])
		expect(screen.getByText(text)).toBeTruthy();
	for (const { name } of tools)
		expect(screen.getByRole("rowheader", { name })).toBeTruthy();
});
