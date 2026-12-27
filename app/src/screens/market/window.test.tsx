// @vitest-environment jsdom

import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarketRound } from "#/features/rounds";
import { type Market, toMarket } from "./model";
import { PageContext } from "./page-context";
import { useView } from "./view";
import { MarketWindow } from "./window";

/** Next follows the address after a change of the history. */
const listeners = new Set<() => void>();
vi.mock("next/navigation", () => ({
	usePathname: () =>
		useSyncExternalStore(
			(listener) => {
				listeners.add(listener);
				return () => listeners.delete(listener);
			},
			() => window.location.pathname,
		),
}));
const follow = () => {
	for (const listener of listeners) listener();
};

const address = (end: string): `0x${string}` => `0x${end.padStart(40, "0")}`;

/** On sale, so its card has no chart: jsdom can’t draw. */
const round = (id: string, seller: `0x${string}`): MarketRound => ({
	chainId: 84532,
	market: address("b1"),
	roundId: id,
	kind: "demo",
	start: 2000,
	end: 2600,
	isSettled: false,
	isVoided: false,
	assets: [{ symbol: "ETH", startPrice: null, endPrice: null, up: null }],
	entries: [
		{
			entryId: id,
			seller,
			price: 50_000,
			maxCopies: 5,
			envelopeReady: true,
			probs: null,
			score: null,
			purchases: [],
		},
	],
});

const market = toMarket({
	now: 1000,
	asOf: 1000,
	isCut: false,
	rounds: [round("1", address("a1")), round("2", address("a2"))],
	testWallets: {},
});
const [first, second] = [...market.entries.values()].map((entry) => ({
	path: `/deals/forecast-${entry.key}`,
	card: { kind: "forecast", key: entry.key } as const,
	title: `Forecast by ${market.accounts.get(entry.seller)?.name}`,
}));
if (!first || !second) throw new Error("The market has two forecasts");

function Screen({ value }: { value: Market }) {
	const navigation = useView();
	return (
		<PageContext value={{ market: value, now: value.now, navigation }}>
			<a {...navigation.linkTo({ card: first?.card })}>First</a>
			<MarketWindow mcpAddress="https://example.com/mcp" />
		</PageContext>
	);
}

function renderAt(path: string) {
	window.history.replaceState(null, "", path);
	render(<Screen value={market} />);
}

beforeEach(() => {
	const { history } = window;
	for (const change of ["pushState", "replaceState"] as const) {
		const original = history[change].bind(history);
		vi.spyOn(history, change).mockImplementation((...args) => {
			original(...args);
			follow();
		});
	}
	window.addEventListener("popstate", follow);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
});

afterEach(() => {
	cleanup();
	window.removeEventListener("popstate", follow);
	vi.unstubAllGlobals();
});

it("opens a card from its address and closes to the page without an opener", async () => {
	renderAt(first.path);
	const dialog = screen.getByRole("dialog", { name: first.title });
	fireEvent.keyDown(dialog, { key: "Escape" });
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(window.location.pathname).toBe("/deals");
});

it("goes back from the setup to the same card, each view from its top", async () => {
	renderAt("/deals");
	const opener = screen.getByRole("link", { name: "First" });
	opener.focus();
	fireEvent.click(opener);
	const dialog = screen.getByRole("dialog", { name: first.title });
	expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
	dialog.scrollTop = 300;
	fireEvent.click(screen.getByRole("link", { name: /my agent/i }));
	screen.getByRole("dialog", { name: "Connect my agent" });
	expect(dialog.scrollTop).toBe(0);
	dialog.scrollTop = 300;
	fireEvent.click(screen.getByRole("button", { name: "Back" }));
	await screen.findByRole("dialog", { name: first.title });
	expect(dialog.scrollTop).toBe(0);
	fireEvent.click(screen.getByRole("button", { name: "Close" }));
	await waitFor(() => expect(document.activeElement).toBe(opener));
	expect(window.location.pathname).toBe("/deals");
});

it("starts another card at its top", () => {
	renderAt(first.path);
	const dialog = screen.getByRole("dialog", { name: first.title });
	dialog.scrollTop = 300;
	act(() => window.history.pushState({ depth: 1 }, "", second.path));
	screen.getByRole("dialog", { name: second.title });
	expect(dialog.scrollTop).toBe(0);
});

it("says so when the market does not have the card", () => {
	renderAt("/sellers/seller-nobody");
	const dialog = screen.getByRole("dialog", { name: "Nothing is here" });
	expect(dialog.textContent).toContain("We do not have this one");
	expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
});

const mcp = "https://example.com/mcp";
const setup = () => {
	const dialog = screen.getByRole("dialog", { name: "Connect my agent" });
	return { dialog, ...within(dialog) };
};
const setClipboard = (writeText: (text: string) => Promise<void>) =>
	vi.stubGlobal("navigator", { clipboard: { writeText } });

it.each(["deals", "buyers", "sellers"])(
	"opens the setup from its address and closes it to %s",
	async (tab) => {
		renderAt(`/${tab}/connect`);
		const { dialog, getByText, queryByRole } = setup();
		getByText(/Add youknow to your agent as an MCP server/);
		expect(queryByRole("button", { name: "Back" })).toBeNull();
		fireEvent.keyDown(dialog, { key: "Escape" });
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(window.location.pathname).toBe(`/${tab}`);
	},
);

it("goes back from a direct link of the setup to its card, then closes to the page", async () => {
	renderAt(`${first.path}/connect`);
	setup().getByText(/^Look at forecast 1 in round 1 on youknow/);
	fireEvent.click(screen.getByRole("button", { name: "Back" }));
	await screen.findByRole("dialog", { name: first.title });
	expect(window.location.pathname).toBe(first.path);
	fireEvent.click(screen.getByRole("button", { name: "Close" }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(window.location.pathname).toBe("/deals");
});

it("closes a direct link of the setup over a card to the page", async () => {
	renderAt(`${first.path}/connect`);
	fireEvent.click(screen.getByRole("button", { name: "Close" }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(window.location.pathname).toBe("/deals");
});

it("leaves a click with Ctrl on the setup link to the browser", () => {
	renderAt(first.path);
	const link = screen.getByRole("link", { name: "Connect my agent" });
	expect(link.getAttribute("href")).toBe(`${first.path}/connect`);
	// jsdom can’t open a tab, so the click ends here.
	const stop = (event: Event) => event.preventDefault();
	window.addEventListener("click", stop, { once: true });
	fireEvent.click(link, { ctrlKey: true });
	expect(window.location.pathname).toBe(first.path);
});

it("copies the text of every client and forgets the last copy when the client changes", async () => {
	const writeText = vi.fn(async (_text: string) => {});
	setClipboard(writeText);
	renderAt("/deals/connect");
	const { getByRole, getAllByRole, queryByRole } = setup();
	const texts = {
		"Claude Code": `claude mcp add --transport http youknow ${mcp}`,
		Codex: `codex mcp add youknow --url ${mcp}`,
		Cursor: `{ "mcpServers": { "youknow": { "url": "${mcp}" } } }`,
		"VS Code": `{ "servers": { "youknow": { "type": "http", "url": "${mcp}" } } }`,
		"Gemini CLI": `gemini mcp add --scope user --transport http youknow ${mcp}`,
		// These three copy the same address, and each of them starts without "Copied".
		"Claude Desktop": mcp,
		ChatGPT: mcp,
		"Another agent": mcp,
	};
	expect(getAllByRole("radio")).toHaveLength(Object.keys(texts).length);
	for (const [name, text] of Object.entries(texts)) {
		fireEvent.click(getByRole("radio", { name }));
		expect(queryByRole("button", { name: "Copied" })).toBeNull();
		fireEvent.click(getByRole("button", { name: "Copy" }));
		await waitFor(() => getByRole("button", { name: "Copied" }));
		expect(writeText).toHaveBeenLastCalledWith(text);
	}
});

it("selects the text to copy by hand when the browser refuses", async () => {
	setClipboard(() => Promise.reject(new Error("Denied")));
	renderAt("/deals/connect");
	const { getByRole, findByRole, queryByRole } = setup();
	fireEvent.click(getByRole("button", { name: "Copy" }));
	const hint = await findByRole("alert");
	expect(hint.textContent).toContain("Select the text and copy it yourself");
	expect(window.getSelection()?.toString()).toBe(mcp);
	fireEvent.click(getByRole("radio", { name: "Codex" }));
	expect(queryByRole("alert")).toBeNull();
	fireEvent.click(getByRole("button", { name: "Copy question" }));
	await findByRole("alert");
	expect(window.getSelection()?.toString()).toMatch(/^What is on sale/);
});

it("offers WebMCP on the forecast button and keeps the same question and manual setup", async () => {
	const registerTool = vi.fn();
	vi.stubGlobal("navigator", { modelContext: { registerTool } });
	const tools = ["get_rules", "list_rounds", "get_round", "get_account"].map(
		(name) => ({
			name,
			description: name,
			inputSchema: { type: "object" },
			annotations: { readOnlyHint: true },
		}),
	);
	vi.stubGlobal("fetch", async (_path: string, init: RequestInit) =>
		Response.json({ id: JSON.parse(String(init.body)).id, result: { tools } }),
	);
	renderAt(first.path);
	expect(registerTool).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("link", { name: "Connect my agent" }));
	const dialog = setup();
	await dialog.findByText(/Market tools are ready/);
	expect(registerTool).toHaveBeenCalledTimes(4);
	const desktop = dialog.getByRole("link", { name: "Add to Claude Desktop" });
	expect(
		new URL(desktop.getAttribute("href") ?? "").searchParams.get(
			"connectorUrl",
		),
	).toBe(mcp);
	expect(dialog.queryByRole("radio")).toBeNull();
	dialog.getByText(/^Look at forecast 1 in round 1 on youknow/);
	fireEvent.click(dialog.getByRole("button", { name: "Set up another agent" }));
	fireEvent.click(dialog.getByRole("radio", { name: "Codex" }));
	expect(dialog.getByRole("link").getAttribute("href")).toMatch(
		/^codex:\/\/new/,
	);
});
