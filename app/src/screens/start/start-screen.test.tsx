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
	const refunds = document.querySelector("#refunds ol");
	expect(
		[...(refunds?.children ?? [])].map((slip) => slip.textContent),
	).toEqual([
		"60% confidence:7.48 USDC",
		"70% confidence:9.82 USDC",
		"80% confidence:12.52 USDC",
	]);
});

it("leads only to its own sections and to connecting an agent", () => {
	render(<StartScreen mcpAddress={mcp} />);
	for (const link of screen.getAllByRole("link")) {
		const href = link.getAttribute("href") ?? "";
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
		Claude: mcp,
		ChatGPT: mcp,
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

it("keeps the button of the header away while one on the page is in sight", async () => {
	let report: IntersectionObserverCallback = () => {};
	const watched: Element[] = [];
	vi.stubGlobal(
		"IntersectionObserver",
		vi.fn((callback: IntersectionObserverCallback) => {
			report = callback;
			return {
				observe: (node: Element) => watched.push(node),
				disconnect: () => {},
			};
		}),
	);
	render(<StartScreen mcpAddress={mcp} />);
	const header = within(screen.getByRole("banner"));
	const box = header.getByText("Connect your agent").parentElement;
	expect(watched).toHaveLength(3);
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
});
