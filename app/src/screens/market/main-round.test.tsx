// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarketRound } from "#/features/rounds";
import { Deals } from "./deals";
import { toMarket } from "./model";
import { PageContext } from "./page-context";
import type { Navigation } from "./view";

let prices: Record<string, number[]>;

beforeEach(() => {
	vi.useFakeTimers();
	prices = { BTC: [100, 101], ETH: [100, 99] };
	vi.stubGlobal("fetch", async () =>
		Response.json({ step: 2, seconds: 2, prices }),
	);
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const START = Date.UTC(2026, 11, 26, 10) / 1000;
const address = (digit: number) => `0x${`${digit}`.repeat(40)}` as const;

const pageOf = (now: number, symbols = ["BTC", "ETH", "SOL"]) => {
	const round: MarketRound = {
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
			up: null,
		})),
		entries: [],
	};
	const market = toMarket({
		now,
		asOf: now,
		isCut: false,
		rounds: [round],
		testWallets: {},
	});
	const navigation = {
		linkTo: () => ({ href: "/deals", onClick: () => {} }),
	} as unknown as Navigation;
	return (
		<PageContext value={{ market, now, navigation }}>
			<Deals />
		</PageContext>
	);
};

const load = (milliseconds = 0) =>
	act(() => vi.advanceTimersByTimeAsync(milliseconds));
/** What the first screen says about a coin: its name and its move. */
const move = (symbol: string) =>
	screen
		.getAllByRole("term")
		.find(({ textContent }) => textContent === symbol)
		?.closest("div")?.textContent;
const chart = () =>
	screen
		.queryByRole("heading", { name: "Prices in this round" })
		?.closest("section");

it("shows every coin and its line, and follows the prices", async () => {
	render(pageOf(START + 60));
	await load();
	expect(move("BTC")).toBe("BTC+1.000%");
	expect(move("ETH")).toBe("ETH−1.000%");
	const rows = () =>
		[...(chart()?.querySelectorAll("li") ?? [])].map((row) => row.textContent);
	expect(rows()).toEqual(["BTC$101.00+1.000%", "ETH$99.00−1.000%"]);
	prices = { BTC: [100, 101], ETH: [100, 102] };
	await load(2_000);
	expect(move("ETH")).toBe("ETH+2.000%");
	expect(rows()).toEqual(["ETH$102.00+2.000%", "BTC$101.00+1.000%"]);
});

it("does not call a missing price a price that stands still", async () => {
	prices = { BTC: [100, 100] };
	render(pageOf(START + 60));
	await load();
	expect(move("BTC")).toBe("BTC0.000%");
	expect(move("SOL")).toBe("SOL…no price yet");
});

it("draws no lines before there are prices", async () => {
	prices = {};
	render(pageOf(START + 60));
	await load();
	expect(chart()).toBeUndefined();
	expect(screen.getByText(/^Since/)).toBeTruthy();
});

it("counts down to zero and then says that the result is counted", async () => {
	const { rerender } = render(pageOf(START + 535));
	expect(screen.getByRole("timer").textContent).toBe("1:05");
	rerender(pageOf(START + 599));
	expect(screen.getByRole("timer").textContent).toBe("0:01");
	rerender(pageOf(START + 600));
	expect(screen.getByRole("timer").textContent).toBe("0:00");
	expect(screen.getByText("Counting the result")).toBeTruthy();
	await load();
});
