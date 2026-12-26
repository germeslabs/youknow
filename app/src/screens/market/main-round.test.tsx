// @vitest-environment jsdom

import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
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
const coins = () => screen.getAllByRole<HTMLInputElement>("radio");
const chosen = () =>
	coins()
		.filter(({ checked }) => checked)
		.map(({ value }) => value);

it("switches the coin and the chart together and keeps the choice when prices change", async () => {
	render(pageOf(START + 60));
	await load();
	expect(chosen()).toEqual(["BTC"]);
	fireEvent.click(screen.getByRole("radio", { name: "ETH −1.000%" }));
	expect(chosen()).toEqual(["ETH"]);
	expect(screen.getByRole("slider", { name: /^Price of ETH/ })).toBeTruthy();
	prices = { BTC: [100, 101], ETH: [100, 102] };
	await load(2_000);
	expect(screen.getByRole("radio", { name: "ETH +2.000%" })).toBeTruthy();
	expect(chosen()).toEqual(["ETH"]);
});

it("does not call a missing price a price that stands still", async () => {
	prices = { BTC: [100, 100] };
	render(pageOf(START + 60));
	await load();
	expect(screen.getByRole("radio", { name: "BTC 0.000%" })).toBeTruthy();
	expect(screen.getByRole("radio", { name: /SOL.*no price yet/ })).toBeTruthy();
});

it("shows the first coin when the chosen one is gone", async () => {
	const { rerender } = render(pageOf(START + 60));
	fireEvent.click(screen.getByRole("radio", { name: /SOL/ }));
	rerender(pageOf(START + 60, ["BTC", "ETH"]));
	expect(chosen()).toEqual(["BTC"]);
	expect(screen.getByRole("slider", { name: /^Price of BTC/ })).toBeTruthy();
	await load();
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
