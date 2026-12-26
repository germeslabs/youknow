// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarketSnapshot } from "#/features/rounds";
import { Buyers } from "./buyers";
import { Deals } from "./deals";
import { toMarket } from "./model";
import { PageContext } from "./page-context";
import { Sellers } from "./sellers";
import { useView } from "./view";

vi.mock("next/navigation", () => ({ usePathname: () => "/deals" }));

beforeEach(() => {
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
	window.history.replaceState(null, "", "/deals");
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const address = (id: number) => `0x${String(id).padStart(40, "0")}` as const;
const buyer = address(99);
const NOW = 10_000;

/** One open round. The first forecast has one buyer, and every next one costs a cent more. */
const snapshot = (forecasts: number): MarketSnapshot => ({
	now: NOW,
	asOf: NOW,
	isCut: false,
	testWallets: { [address(1)]: "youknow test seller: bull" },
	rounds: [
		{
			chainId: 84532,
			market: "0x00000000000000000000000000000000000000b1",
			roundId: "1",
			kind: "demo",
			start: NOW + 600,
			end: NOW + 1200,
			isSettled: false,
			isVoided: false,
			assets: [{ symbol: "ETH", startPrice: null, endPrice: null, up: null }],
			entries: Array.from({ length: forecasts }, (_, index) => ({
				entryId: String(index + 1),
				seller: address(index + 1),
				price: 50_000 + index * 10_000,
				maxCopies: 4,
				envelopeReady: true,
				probs: null,
				score: null,
				purchases: index === 0 ? [{ buyer, time: NOW - 60, back: null }] : [],
			})),
		},
	],
});

function Page({
	forecasts = 1,
	children,
}: {
	forecasts?: number;
	children: ReactNode;
}) {
	const navigation = useView();
	const market = toMarket(snapshot(forecasts));
	return (
		<PageContext value={{ market, now: NOW, navigation }}>
			{children}
		</PageContext>
	);
}

/** The link of the only row, which must also be the only link in it. */
function rowOf(name: RegExp) {
	const link = screen.getByRole("link", { name });
	const item = link.closest("li");
	if (!item) throw new Error("Not a row of a list");
	expect(within(item).getAllByRole("link")).toEqual([link]);
	return link;
}

function expectOpens(link: HTMLElement, path: string) {
	expect(link.getAttribute("href")).toBe(path);
	// The browser opens a new tab. Without a real page the test only sees that the click is left to it.
	const steps = window.history.length;
	const leave = (event: Event) => {
		expect(event.defaultPrevented).toBe(false);
		event.preventDefault();
	};
	window.addEventListener("click", leave, { once: true });
	fireEvent.click(link, { ctrlKey: true });
	expect(window.history.length).toBe(steps);
	fireEvent.click(link);
	expect(window.location.pathname).toBe(path);
}

it("opens a forecast on sale and lists the rest on demand", () => {
	// The prices of the chart are not asked for.
	vi.stubGlobal("fetch", () => new Promise(() => {}));
	render(
		<Page forecasts={12}>
			<Deals />
		</Page>,
	);
	const rows = () => screen.getAllByRole("link", { name: /Forecast for/ });
	expect(rows()).toHaveLength(10);
	const row = rowOf(/^Bull ?Ours .* 1 buyer 3 of 4 left 0\.05 USDC a copy/);
	expect(rows()[0]).toBe(row);
	fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
	expect(rows()).toHaveLength(12);
	expectOpens(row, "/deals/forecast-1-000000");
});

it("opens a buyer from any part of the row", () => {
	render(
		<Page>
			<Buyers />
		</Page>,
	);
	const row = within(screen.getByRole("table")).getByRole("link");
	expect(row.closest("tr")?.textContent).toMatch(/^0x0000…0099…1………$/);
	expectOpens(row, `/deals/buyer-${buyer}`);
});

it("opens a seller who is too early to judge", () => {
	render(
		<Page>
			<Sellers />
		</Page>,
	);
	const row = rowOf(/^Bull 1 forecast New here no finished rounds 1 copy sold/);
	expectOpens(row, `/deals/seller-${address(1)}`);
});
