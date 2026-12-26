// @vitest-environment jsdom

import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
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
