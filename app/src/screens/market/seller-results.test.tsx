// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarketRound, MarketSnapshot } from "#/features/rounds";
import { toMarket } from "./model";
import { PageContext } from "./page-context";
import {
	beatsCoinFlip,
	rankSellers,
	recordOf,
	resultOf,
} from "./seller-results";
import { Sellers } from "./sellers";
import type { View } from "./view";
import { MarketWindow } from "./window";

beforeEach(() => {
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const address = (end: string): `0x${string}` => `0x${end.padStart(40, "0")}`;
const [a, b, c, d] = ["a1", "b2", "c3", "d4"].map(address) as [
	`0x${string}`,
	`0x${string}`,
	`0x${string}`,
	`0x${string}`,
];
const NOW = 1_000_000;

const calls = (name: string, rightCalls: number, calls: number) => ({
	name,
	calls,
	rightCalls,
	share: calls ? (rightCalls / calls) * 100 : 0,
});

it("ranks from 30 calls on, by the exact share and then by the calls", () => {
	const { ranked, early } = rankSellers([
		calls("29 calls", 28, 29),
		calls("half", 15, 30),
		calls("no calls", 0, 0),
		calls("short", 20, 32),
		calls("long", 40, 64),
		// Both of these are 64% when rounded.
		calls("less", 636, 1000),
		calls("16 of 25", 16, 25),
		calls("best", 32, 50),
	]);
	expect(ranked.map(({ name }) => name)).toEqual([
		"best",
		"less",
		"long",
		"short",
		"half",
	]);
	expect(early.map(({ name }) => name)).toEqual([
		"29 calls",
		"no calls",
		"16 of 25",
	]);
	expect(ranked.filter(beatsCoinFlip)).toHaveLength(4);
});

/** One round of ten minutes. The coin rises. The price of a copy is 0.10 USDC. */
const round = (
	id: number,
	seller: `0x${string}`,
	prob: number | null,
	change: {
		back?: number;
		isVoided?: boolean;
		up?: null;
		isOpen?: boolean;
	} = {},
): MarketRound => {
	const start = change.isOpen ? NOW + 100 : NOW - 600_000 + id * 600;
	return {
		chainId: 84532,
		market: address("e5"),
		roundId: String(id),
		kind: "demo",
		start,
		end: start + 600,
		isSettled: !change.isOpen,
		isVoided: change.isVoided ?? false,
		assets: [
			{
				symbol: "ETH",
				startPrice: 1,
				endPrice: 2,
				up: change.up === undefined && !change.isOpen ? true : null,
			},
		],
		entries: [
			{
				entryId: String(id),
				seller,
				price: 100_000,
				maxCopies: 3,
				envelopeReady: true,
				probs: prob === null ? null : [prob],
				score: change.isOpen ? null : 0,
				purchases:
					change.back === undefined
						? []
						: [{ buyer: address("f6"), time: start - 60, back: change.back }],
			},
		],
	};
};

/** A is right in 32 of 50 calls, B in 15 of 30 and C in 24 of 29. D has no calls at all. */
function marketOf(extra: MarketRound[] = []) {
	let id = 0;
	const many = (seller: `0x${string}`, right: number, all: number) =>
		Array.from({ length: all }, (_, i) =>
			round(++id, seller, i < right ? 7000 : 3000),
		);
	const snapshot: MarketSnapshot = {
		now: NOW,
		asOf: NOW,
		isCut: false,
		testWallets: { [a]: "youknow test seller: bull" },
		rounds: [
			...many(b, 15, 30),
			...many(c, 24, 29),
			...many(a, 32, 50),
			round(200, a, null, { isOpen: true }),
			round(201, d, null, { isOpen: true }),
			...extra,
		],
	};
	return toMarket(snapshot);
}

const clockOf = (time: number) => String(time);
const accountIn = (market: ReturnType<typeof toMarket>, seller: string) => {
	const account = market.accounts.get(seller);
	if (!account) throw new Error("Not in the market");
	return account;
};

it("counts no call without a side, a result or a public forecast", () => {
	const market = marketOf([
		round(210, d, 4500),
		round(211, d, 5000),
		round(212, d, 5500),
		round(213, d, 9000, { up: null }),
		round(214, d, 9000, { isVoided: true }),
		round(215, d, null),
	]);
	expect(recordOf(accountIn(market, d), clockOf)).toMatchObject({
		calls: 0,
		rightCalls: 0,
		rounds: [],
	});
});

it("turns the result of the buyers around", () => {
	const lost = marketOf([round(210, a, 7000, { back: 220_000 })]);
	expect(resultOf(accountIn(lost, a))).toEqual({
		kind: "lost",
		amount: "0.12",
	});
	const earned = marketOf([round(210, a, 7000, { back: 30_000 })]);
	expect(resultOf(accountIn(earned, a))).toEqual({
		kind: "earned",
		amount: "0.07",
	});
	expect(resultOf(accountIn(marketOf(), a))).toEqual({
		kind: "even",
		amount: "0.00",
	});
});

function renderPage(card: View["card"] = null) {
	const market = marketOf();
	const open = vi.fn();
	const nothing = () => {};
	render(
		<PageContext
			value={{
				market,
				now: NOW,
				navigation: {
					view: { tab: "sellers", card, isConnecting: false },
					linkTo: (view) => ({
						href: `/${view.card?.kind}/${view.card?.key}`,
						onClick: () => open(view.card),
					}),
					isDeep: () => false,
					back: nothing,
					close: nothing,
				},
			}}
		>
			{card ? <MarketWindow mcpAddress="https://example.com/mcp" /> : null}
			{card ? null : <Sellers />}
		</PageContext>,
	);
	return open;
}

it("puts A before B in the table and leaves C and D for later", () => {
	const open = renderPage();
	screen.getByRole("heading", { name: /^Only 1 of 2 sellers beats/ });
	const [, first, second] = screen.getAllByRole("row");
	expect(first?.textContent).toMatch(/^Bull.*64%70%/);
	expect(second?.textContent).toMatch(/50%70%/);
	const section = screen
		.getByRole("heading", { name: "Too early to tell" })
		.closest("section") as HTMLElement;
	const early = within(section)
		.getAllByRole("listitem")
		.map((row) => row.textContent);
	expect(early).toHaveLength(2);
	expect(early[0]).toContain("24 of 29 calls");
	expect(early[1]).toContain("New here");
	if (first) fireEvent.click(within(first).getByRole("link"));
	expect(open).toHaveBeenLastCalledWith({ kind: "seller", key: a });
	const link = screen.getByRole("link", { name: /24 of 29 calls/ });
	fireEvent.click(link);
	expect(open).toHaveBeenLastCalledWith({ kind: "seller", key: c });
});

it("shows the same record in the card of a seller and of a forecast", () => {
	const text = () => screen.getByRole("dialog").textContent;
	const same = "64%of calls were right32 right, 18 wrong";
	renderPage({ kind: "seller", key: a });
	expect(text()).toContain(same);
	expect(text()).toContain("On sale now for 0.10 USDC. 3 copies left");
	expect(text()).toContain("sales close in 1:10.");
	expect(text()).toContain(a);
	cleanup();
	renderPage({ kind: "forecast", key: `200-${"0".repeat(6)}` });
	expect(text()).toContain("How often Bull was right");
	expect(text()).toContain(same);
	cleanup();
	renderPage({ kind: "forecast", key: `201-${"0".repeat(6)}` });
	expect(text()).toContain("has no finished calls yet");
	expect(text()).not.toContain("How often");
});
