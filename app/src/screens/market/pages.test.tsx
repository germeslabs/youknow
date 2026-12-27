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
import { MarketFrame } from "./market-screen";
import { canBuy, toMarket } from "./model";
import { PageContext } from "./page-context";
import { useView } from "./view";

/** Next follows the address after a change of the history. */
const listeners = new Set<() => void>();
const follow = () => {
	for (const listener of listeners) listener();
};
const moved = () => act(follow);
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

const START = Date.UTC(2026, 11, 26, 10) / 1000;
const NOW = START + 1300;
const [seller, buyer] = [2, 3].map(
	(digit) => `0x${`${digit}`.repeat(40)}` as `0x${string}`,
) as [`0x${string}`, `0x${string}`];

/** One purchase for 0.10 USDC. Less than the price came back when the seller was right. */
const round = (id: number, isRight: boolean, back: number): MarketRound => ({
	chainId: 84532,
	market: "0x00000000000000000000000000000000000000b1",
	roundId: `${id}`,
	kind: "demo",
	start: START + (id - 1) * 600,
	end: START + id * 600,
	isSettled: true,
	isVoided: false,
	assets: [{ symbol: "ETH", startPrice: 1, endPrice: 2, up: true }],
	entries: [
		{
			entryId: `${id}`,
			seller,
			price: 100_000,
			maxCopies: 5,
			envelopeReady: true,
			probs: [isRight ? 7000 : 3000],
			score: 1 - back / 100_000,
			purchases: [{ buyer, time: START + id, back }],
		},
	],
});
const market = toMarket({
	now: NOW,
	asOf: NOW,
	isCut: false,
	rounds: [round(1, true, 60_000), round(2, false, 150_000)],
	testWallets: {
		[seller]: "youknow test seller: bull",
		[buyer]: "youknow test buyer 1",
	},
});

function Site() {
	const navigation = useView();
	return (
		<PageContext value={{ market, now: NOW, navigation }}>
			<MarketFrame isLive mcpAddress="https://example.com/api/mcp" home="/" />
		</PageContext>
	);
}

beforeEach(() => {
	vi.stubGlobal("scrollTo", () => {});
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
	// The page asks for the prices of its round. Here nothing answers.
	vi.stubGlobal("fetch", () => new Promise(() => {}));
	window.history.replaceState(null, "", "/deals");
	window.addEventListener("popstate", moved);
});
afterEach(() => {
	cleanup();
	window.removeEventListener("popstate", moved);
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const press = (element: HTMLElement) => {
	fireEvent.click(element);
	act(follow);
};

const text = () => document.body.textContent;
const tab = (name: string) =>
	press(screen.getAllByRole("link", { name })[0] as HTMLElement);
const card = (name: string) => screen.findByRole("dialog", { name });

it("shows the same money of two deals on every page and in every card", async () => {
	render(<Site />);
	// One of the two paid extra: 0.05 on top of the price.
	expect(text()).toContain("+0.05USDC extra for the buyers");
	press(screen.getByRole("link", { name: /from Bull.*\+0\.05/ }));
	expect((await card("Forecast by Bull")).textContent).toContain(
		"The seller paid",
	);
	press(screen.getByRole("button", { name: "Close" }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

	// Both together: 0.21 back for 0.20.
	tab("Buyers");
	expect(text()).toContain("Best result+0.01");
	const row = screen.getByRole("row", { name: /^Test buyer 1/ });
	expect(row.textContent).toContain("+0.01");
	press(within(row).getByRole("link"));
	const bought = await card("Test buyer 1");
	expect(bought.textContent).toContain("+0.01USDC more than paid");

	// What the buyer gained the seller lost.
	press(within(bought).getByRole("link", { name: /^Bull/ }));
	expect((await card("Bull")).textContent).toContain("Lost, USDC0.01");
});

it("comes back from a seller to the buyer, then to the page the visitor was on", async () => {
	window.history.replaceState(null, "", "/buyers");
	render(<Site />);
	press(
		screen.getAllByRole("link", { name: /^Test buyer 1/ })[0] as HTMLElement,
	);
	const bought = await card("Test buyer 1");
	press(within(bought).getByRole("link", { name: /^Bull/ }));
	await card("Bull");
	press(screen.getByRole("button", { name: "Back" }));
	await card("Test buyer 1");
	press(screen.getByRole("button", { name: "Close" }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(window.location.pathname).toBe("/buyers");
});

function SiteWith({ data }: { data: typeof market }) {
	const navigation = useView();
	return (
		<PageContext value={{ market: data, now: NOW, navigation }}>
			<MarketFrame isLive mcpAddress="https://example.com/api/mcp" home="/" />
		</PageContext>
	);
}

it("offers nothing for sale when the copy of the blockchain is old", () => {
	const open = round(3, true, 60_000);
	const asOf = (seconds: number) =>
		toMarket({
			now: NOW,
			asOf: NOW - seconds,
			isCut: false,
			rounds: [
				{
					...open,
					start: NOW + 600,
					end: NOW + 1200,
					isSettled: false,
					entries: open.entries.map((entry) => ({
						...entry,
						probs: null,
						score: null,
					})),
				},
			],
			testWallets: {},
		});
	const [fresh, old] = [asOf(10), asOf(900)];
	const canBuyAny = ({ entries }: typeof fresh) =>
		[...entries.values()].some((entry) => canBuy(entry, NOW));
	expect(canBuyAny(fresh)).toBe(true);
	expect(canBuyAny(old)).toBe(false);

	window.history.replaceState(null, "", "/deals");
	const { rerender } = render(<SiteWith data={fresh} />);
	expect(screen.getByText(/^On sale for/)).toBeTruthy();
	expect(screen.queryByRole("status")).toBeNull();
	rerender(<SiteWith data={old} />);
	expect(screen.queryByText(/^On sale for/)).toBeNull();
	expect(screen.getByRole("status").textContent).toMatch(/behind.*15 min/);
});
