// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarketEntry, MarketRound } from "#/features/rounds";
import { useCard } from "./cards";
import { Deals } from "./deals";
import { availabilityOf, forecastState, offersOf } from "./forecast-state";
import { amount } from "./format";
import { type Market, toMarket } from "./model";
import { PageContext } from "./page-context";
import type { Navigation } from "./view";

beforeEach(() => {
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const START = Date.UTC(2026, 11, 26, 10) / 1000;
const SALES_END = START - 30;
const address = (digit: number) => `0x${`${digit}`.repeat(40)}` as const;

/** A forecast for 0.08 USDC with 1 of 4 copies sold. */
const forecast = (change: Partial<MarketEntry> = {}): MarketEntry => ({
	entryId: "1",
	seller: address(2),
	price: 80_000,
	maxCopies: 4,
	envelopeReady: true,
	probs: null,
	score: null,
	purchases: [{ buyer: address(3), time: START - 90, back: null }],
	...change,
});
/** From 10:00 to 10:10 UTC. */
const marketOf = (
	entries: MarketEntry[],
	{
		symbols = ["BTC", "ETH"],
		...change
	}: Partial<MarketRound> & {
		symbols?: string[];
	} = {},
) =>
	toMarket({
		now: START,
		asOf: START,
		isCut: false,
		rounds: [
			{
				chainId: 84532,
				market: address(1),
				roundId: "1",
				kind: "demo",
				start: START,
				end: START + 600,
				isSettled: false,
				isVoided: false,
				assets: symbols.map((symbol) => ({
					symbol,
					startPrice: null,
					endPrice: null,
					up: change.isSettled ? true : null,
				})),
				entries,
				...change,
			},
		],
		testWallets: {},
	});
const entryOf = (market: Market) => {
	const [entry] = market.entries.values();
	if (!entry) throw new Error("No forecast");
	return entry;
};
/** Settled, with the forecast in public: 90% for the first coin, then 10%. */
const finished = (score: number, probs: number[] | null = [9000, 1000]) =>
	entryOf(marketOf([forecast({ score, probs })], { isSettled: true }));

it("sells until 30 seconds before the start", () => {
	const entry = entryOf(marketOf([forecast()]));
	expect(forecastState(entry, SALES_END - 10)).toEqual({
		kind: "sale",
		closesIn: 10,
	});
	expect(availabilityOf(entry, SALES_END - 10)).toBe("3 of 4 left");
	expect(forecastState(entry, SALES_END)).toEqual({ kind: "shut" });
	expect(availabilityOf(entry, SALES_END)).toBe("Sales closed");
	expect(forecastState(entry, START)).toEqual({ kind: "running" });
	expect(forecastState(entry, START + 600)).toEqual({ kind: "counting" });
});

it("tells sold out from not for sale", () => {
	const at = (change: Partial<MarketEntry>) =>
		availabilityOf(entryOf(marketOf([forecast(change)])), START - 60);
	expect(at({ maxCopies: 1 })).toBe("Sold out");
	expect(at({ envelopeReady: false })).toBe("Not for sale");
});

it("puts what can be bought first, then the cheaper forecast", () => {
	const market = marketOf([
		forecast({ entryId: "1", price: 50_000, maxCopies: 1 }),
		forecast({ entryId: "2", price: 90_000 }),
		forecast({ entryId: "3", price: 60_000, envelopeReady: false }),
		forecast({ entryId: "4", price: 70_000 }),
	]);
	const [round] = market.rounds;
	const ids = round && offersOf(round, START - 60).map(({ id }) => Number(id));
	expect(ids).toEqual([4, 2, 1, 3]);
});

it("says who paid whom for one copy", () => {
	const lost = forecastState(finished(-0.25), START + 700);
	if (lost.kind !== "result") throw new Error("Not a result");
	expect(lost.isPaidBySeller).toBe(true);
	expect(amount(lost.change)).toBe("0.02");
	expect(amount(lost.back)).toBe("0.10");
	expect(lost.calls).toEqual([
		{ symbol: "BTC", chance: 90, isRight: true },
		{ symbol: "ETH", chance: 10, isRight: false },
	]);
	const won = forecastState(finished(0.25), START + 700);
	if (won.kind !== "result") throw new Error("Not a result");
	expect(won.isPaidBySeller).toBe(false);
	expect(amount(won.back)).toBe("0.06");
});

it("gives the price back for a cancelled round and more for a forecast that was never opened", () => {
	const cancelled = entryOf(marketOf([forecast()], { isVoided: true }));
	expect(forecastState(cancelled, START + 700)).toEqual({
		kind: "cancelled",
		back: 0.08,
	});
	const unopened = forecastState(finished(-1.6, null), START + 700);
	expect(unopened.kind).toBe("unopened");
	expect("back" in unopened && amount(unopened.back)).toBe("0.208");
});

const navigation = {
	linkTo: ({ card }: { card?: { key: string } }) => ({
		href: `/deals/forecast-${card?.key}`,
		onClick: () => {},
	}),
} as unknown as Navigation;
function Card({ id }: { id: string }) {
	return useCard({ kind: "forecast", key: id })?.content;
}
const cardAt = (market: Market, now: number) => (
	<PageContext value={{ market, now, navigation }}>
		<Card id={entryOf(market).key} />
	</PageContext>
);

it("keeps the calls out of the page until the result, even if the data has them", () => {
	const market = marketOf([forecast({ probs: [9000, 1000] })]);
	const { container, rerender } = render(cardAt(market, START - 60));
	for (const now of [START - 60, SALES_END, START, START + 600]) {
		rerender(cardAt(market, now));
		expect(container.innerHTML).not.toMatch(/90|↑|↓|sure|right|wrong/);
	}
	const cancelled = marketOf([forecast({ probs: [9000, 1000] })], {
		isVoided: true,
	});
	rerender(cardAt(cancelled, START + 700));
	expect(container.innerHTML).not.toMatch(/90|↑|↓|sure|right|wrong/);
});

const time = (seconds: number) =>
	new Date(seconds * 1000).toLocaleTimeString("en-GB", {
		hour: "2-digit",
		minute: "2-digit",
	});

it("says when buyers can read the forecast and when everybody can", () => {
	const market = marketOf([forecast()]);
	const { container, rerender } = render(cardAt(market, START - 60));
	expect(container.textContent).toContain(`Buyers read it at ${time(START)}`);
	rerender(cardAt(market, SALES_END));
	expect(container.textContent).toContain(`Opens for buyers at ${time(START)}`);
	rerender(cardAt(market, START));
	expect(container.textContent).toContain(`Public after ${time(START + 600)}`);
});

const fact = (name: string) =>
	screen.getByText(name).closest("div")?.querySelector("dd")?.textContent;

it("shows the price and what came back for one copy", () => {
	const lost = marketOf([forecast({ score: -0.25, probs: [9000, 1000] })], {
		isSettled: true,
	});
	const { rerender } = render(cardAt(lost, START + 700));
	expect(fact("Price, USDC")).toBe("0.08");
	expect(fact("Came back")).toBe("0.10");
	rerender(cardAt(marketOf([forecast()], { isVoided: true }), START + 700));
	expect(fact("Came back")).toBe("0.08");
});

it("shows the calls of three coins in the order of the round", () => {
	const market = marketOf(
		[forecast({ score: -0.25, probs: [9000, 1000, 5000] })],
		{ isSettled: true, symbols: ["SOL", "BTC", "ETH"] },
	);
	const { container } = render(cardAt(market, START + 700));
	expect(
		screen.getAllByRole("listitem").map(({ textContent }) => textContent),
	).toEqual([
		"SOL ↑90% sure✓ right",
		"BTC ↓90% sure✕ wrong",
		"ETH 50% sureNo side",
	]);
	expect(container.textContent).toContain("The seller paid0.02 USDC per copy");
});

it("lists five forecasts, and the others after Show all", () => {
	const market = marketOf(
		Array.from({ length: 6 }, (_, i) =>
			forecast({ entryId: `${i + 1}`, price: 50_000 + i * 10_000 }),
		),
	);
	render(
		<PageContext value={{ market, now: SALES_END - 10, navigation }}>
			<Deals />
		</PageContext>,
	);
	const links = () =>
		screen
			.getAllByRole("link")
			.map((link) => link.getAttribute("href"))
			.filter((href) => href?.match(/forecast-\d/));
	expect(links()).toHaveLength(5);
	fireEvent.click(screen.getByRole("button", { name: "Show all 6" }));
	expect(links()).toHaveLength(6);
	expect(links()[0]).toMatch(/^\/deals\/forecast-1-/);
});
