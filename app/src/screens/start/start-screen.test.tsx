// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StartScreen } from "./start-screen";

const mcp = "https://example.invalid/api/mcp";
const command = `claude mcp add --transport http youknow ${mcp}`;

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function clipboard() {
	const writeText = vi.fn().mockResolvedValue(undefined);
	vi.stubGlobal("navigator", { clipboard: { writeText } });
	return writeText;
}

function openWindow() {
	const [button] = screen.getAllByRole("button", {
		name: "Connect your agent",
	});
	if (!button) throw new Error("No button");
	fireEvent.click(button);
	return within(screen.getByRole("dialog", { name: "Connect your agent" }));
}

it("says in text who pays and how much, as the contract counts it", () => {
	render(<StartScreen mcpAddress={mcp} />);
	expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
		"When a forecast is wrong, the seller pays",
	);
	const note = within(
		screen.getByRole("figure", { name: "Example of a wrong forecast" }),
	);
	expect(note.getByText("Refund").parentElement?.textContent).toBe(
		"Refund5.00 USDC",
	);
	expect(
		note.getByText("From the seller’s deposit").parentElement?.textContent,
	).toBe("From the seller’s deposit7.52 USDC");
	screen.getByText("If all three calls are wrong, the buyer gets 12.52 USDC", {
		exact: false,
	});
});

it("shows what a seller earns and pays at every confidence, as the contract counts it", () => {
	render(<StartScreen mcpAddress={mcp} />);
	const slider = screen.getByRole("slider", { name: "How sure the seller is" });
	const section = document.querySelector("#refunds");
	const shown = () => [
		slider.getAttribute("aria-valuetext"),
		...[...(section?.querySelectorAll("dd") ?? [])].map((dd) => dd.textContent),
	];
	const size = () =>
		Number(section?.innerHTML.match(/width: ([\d.]+)%/)?.[1] ?? Number.NaN);
	expect(shown()).toEqual(["80% sure", "4.28 USDC", "7.52 USDC"]);
	expect(size()).toBe(100);
	fireEvent.change(slider, { target: { value: "9" } });
	expect(shown()).toEqual(["60% sure", "2.12 USDC", "2.48 USDC"]);
	expect(size()).toBeCloseTo(100 * Math.sqrt(2.48 / 7.52), 3);
	fireEvent.change(slider, { target: { value: "0" } });
	expect(shown()).toEqual(["51% sure", "0.68 USDC", "0.68 USDC"]);
});

it("leads only to its own sections, to the app, to the docs and to connecting an agent", () => {
	render(<StartScreen mcpAddress={mcp} />);
	expect(
		screen.getByRole("link", { name: "See live deals" }).getAttribute("href"),
	).toBe("/deals");
	expect(
		screen
			.getByRole("link", { name: "Read the MCP docs" })
			.getAttribute("href"),
	).toBe("/docs");
	for (const link of screen.getAllByRole("link")) {
		const href = link.getAttribute("href") ?? "";
		if (href === "/deals" || href === "/docs") continue;
		expect(document.querySelector(href), href).not.toBeNull();
	}
	expect(
		new Set(screen.getAllByRole("button").map((button) => button.textContent)),
	).toEqual(new Set(["Connect your agent", "Copy"]));
});

it("copies the command from the page", async () => {
	const write = clipboard();
	render(<StartScreen mcpAddress={mcp} />);
	fireEvent.click(screen.getByRole("button", { name: "Copy" }));
	await waitFor(() => expect(write).toHaveBeenCalledWith(command));
});

it("gives every agent its own text in one window without steps", async () => {
	const write = clipboard();
	render(<StartScreen mcpAddress={mcp} />);
	const dialog = openWindow();
	const texts = {
		"Claude Code": command,
		Codex: `codex mcp add youknow --url ${mcp}`,
		Cursor: `{ "mcpServers": { "youknow": { "url": "${mcp}" } } }`,
		"VS Code": `{ "servers": { "youknow": { "type": "http", "url": "${mcp}" } } }`,
		"Claude Desktop": mcp,
		ChatGPT: mcp,
		"Gemini CLI": `gemini mcp add --scope user --transport http youknow ${mcp}`,
		"Another agent": mcp,
	};
	expect(dialog.getAllByRole("radio")).toHaveLength(Object.keys(texts).length);
	for (const [name, text] of Object.entries(texts)) {
		fireEvent.click(dialog.getByRole("radio", { name }));
		fireEvent.click(dialog.getByRole("button", { name: "Copy" }));
		await waitFor(() => expect(write).toHaveBeenLastCalledWith(text));
	}
	expect(dialog.queryByText(/wallet|task/i)).toBeNull();
	expect(dialog.queryByRole("button", { name: "Next" })).toBeNull();
});

it("only says that a copy failed when the browser refuses", async () => {
	clipboard().mockRejectedValue(new Error("Denied"));
	render(<StartScreen mcpAddress={mcp} />);
	const dialog = openWindow();
	fireEvent.click(dialog.getByRole("button", { name: "Copy" }));
	await dialog.findByRole("button", { name: "Copy failed" });
	expect(dialog.queryByRole("alert")).toBeNull();
});

it("keeps the button of the header away while one on the page is in sight", async () => {
	let report: IntersectionObserverCallback = () => {};
	let resize = () => {};
	let margin: string | undefined;
	let watched: Element[] = [];
	const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get");
	height.mockReturnValue(60);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(callback: () => void) {
				resize = callback;
			}
			observe() {
				resize();
			}
			disconnect() {}
		},
	);
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			constructor(
				callback: IntersectionObserverCallback,
				options?: IntersectionObserverInit,
			) {
				report = callback;
				margin = options?.rootMargin;
			}
			observe(node: Element) {
				watched.push(node);
			}
			disconnect() {
				watched = [];
			}
		},
	);
	render(<StartScreen mcpAddress={mcp} />);
	const header = within(screen.getByRole("banner"));
	const box = header.getByText("Connect your agent").parentElement;
	expect(watched).toHaveLength(3);
	expect(margin).toBe("-60px 0px 0px");
	expect(box?.className).toContain("invisible");
	const see = (isIntersecting: boolean) =>
		report(
			[{ target: watched[0], isIntersecting } as IntersectionObserverEntry],
			{} as IntersectionObserver,
		);
	see(false);
	await waitFor(() => expect(box?.className).not.toContain("invisible"));
	see(true);
	await waitFor(() => expect(box?.className).toContain("invisible"));

	// A wider window has a taller header.
	height.mockReturnValue(72);
	resize();
	expect(watched).toHaveLength(3);
	expect(margin).toBe("-72px 0px 0px");
});

it("falls back to the agent picker if the market cannot list WebMCP tools", async () => {
	const registerTool = vi.fn();
	const fetch = vi.fn().mockRejectedValue(new Error("Offline"));
	vi.stubGlobal("navigator", { modelContext: { registerTool } });
	vi.stubGlobal("fetch", fetch);
	render(<StartScreen mcpAddress={mcp} />);
	expect(fetch).not.toHaveBeenCalled();
	const dialog = openWindow();
	await dialog.findByRole("link", { name: "Add to Claude Desktop" });
	expect(fetch).toHaveBeenCalledOnce();
	expect(registerTool).not.toHaveBeenCalled();
});
