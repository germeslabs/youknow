// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarketEntry, MarketRound } from "#/features/rounds";
import { Deals } from "./deals";
import { toMarket } from "./model";
import { PageContext } from "./page-context";
import { type Navigation, pathOf, type View } from "./view";

beforeEach(() => {
	vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const START = Date.UTC(2026, 11, 26, 10) / 1000;
const address = (digit: number) => `0x${`${digit}`.repeat(40)}` as const;

/** A finished ten-minute round, number 1 ends at 10:10 UTC. Its buyer paid 1 USDC and got `back`. */
const roundOf = (
	number: number,
	back: number,
	change: Partial<MarketRound> = {},
	probs: number[] = [],
): MarketRound => ({
	chainId: 84532,
	market: address(1),
	roundId: `${number}`,
	kind: "demo",
	start: START + (number - 1) * 600,
	end: START + number * 600,
	isSettled: true,
	isVoided: false,
	assets: [],
	entries: [
		{
			entryId: `${number}`,
			seller: address(2),
			price: 1_000_000,
			maxCopies: 5,
			envelopeReady: true,
			probs,
			score: 1 - back,
			purchases: [
				{ buyer: address(3), time: START, back: Math.round(back * 1e6) },
			],
		},
	],
	...change,
});

const show = (rounds: MarketRound[]) => {
	const now = START + rounds.length * 600 + 60;
	const market = toMarket({
		now,
		asOf: now,
		isCut: false,
		rounds,
		testWallets: {},
	});
	const navigation = {
		linkTo: ({ card }: Partial<View>) => ({
			href: pathOf({ tab: "deals", card: card ?? null, isConnecting: false }),
			onClick: () => {},
		}),
	} as unknown as Navigation;
	render(
		<PageContext value={{ market, now, navigation }}>
			<Deals />
		</PageContext>,
	);
};
const several = (count: number, backOf: (number: number) => number) =>
	Array.from({ length: count }, (_, i) => roundOf(i + 1, backOf(i + 1)));

const part = (title: string) => {
	const section = screen
		.getByRole("heading", { name: title })
		.closest("section");
	if (!section) throw new Error("Not a section");
	return section;
};
/** The rounds of the chart, first those for a wide screen and then those for a phone. */
const waves = () =>
	within(part("Who got the money"))
		.getAllByRole("list")
		.map((list) => within(list).getAllByRole("listitem"));

it("shows ten rounds, and the last five of them on a phone", () => {
	show(several(12, (number) => 1 + number / 10));
	const [wide, phone] = waves();
	expect(wide).toHaveLength(10);
	expect(phone).toHaveLength(5);
	expect(wide?.at(-1)?.textContent).toMatch(/^1\.20 .*0\.00 .*1 of 1$/);
	expect(phone?.at(-1)?.textContent).toBe(wide?.at(-1)?.textContent);
});

it("gives the money of a wrong forecast to the buyer and of a right one to the seller", () => {
	show([roundOf(1, 1.5), roundOf(2, 0.4)]);
	const [first, second] = waves()[0] ?? [];
	expect(first?.textContent).toMatch(/^0\.50 .*0\.00 .*1 of 1$/);
	expect(second?.textContent).toMatch(/^0\.00 .*0\.60 .*0 of 1$/);
});

it("draws no line through a single round", () => {
	show(several(1, () => 1.5));
	expect(screen.queryByText("Who got the money")).toBeNull();
});

it("lists the finished deals and what the buyer got", () => {
	show([roundOf(1, 1.5), roundOf(2, 0.4)]);
	const rows = within(part("How the last deals ended")).getAllByRole("link");
	expect(rows.map((row) => row.getAttribute("href"))).toEqual([
		"/deals/forecast-1-111111",
		"/deals/forecast-2-111111",
	]);
	expect(rows[0]?.textContent).toContain("+0.50 USDC");
	expect(rows[1]?.textContent).toContain("−0.60 USDC");
});

it("does not call a seller right when a round was cancelled", () => {
	show([roundOf(1, 1, { isVoided: true }), roundOf(2, 1.5)]);
	const [row] = within(part("How the last deals ended")).getAllByRole("link");
	expect(row?.textContent).toContain("money back");
	expect(row?.textContent).not.toContain("seller was right");
});

const coin = (symbol: string, up: boolean, endPrice: number) => ({
	symbol,
	startPrice: 100,
	endPrice,
	up,
});
const forecast = (entryId: string, probs: number[]): MarketEntry => ({
	entryId,
	seller: address(Number(entryId)),
	price: 100_000,
	maxCopies: 5,
	envelopeReady: true,
	probs,
	score: 0,
	purchases: [],
});

it("counts who was right about each coin, without those who took no side", () => {
	show([
		roundOf(1, 1, {
			assets: [coin("BTC", true, 101), coin("ETH", false, 99)],
			entries: [
				forecast("2", [8000, 7000]),
				forecast("3", [6000, 5000]),
				forecast("4", [3000, 2000]),
			],
		}),
	]);
	const text = part("Who saw it coming").textContent;
	expect(text).toContain("BTCrose +1.000%2 of 3 sellers right");
	expect(text).toContain("ETHfell −1.000%1 of 2 sellers right");
});

it("says nothing about a round whose forecasts nobody opened", () => {
	const [round] = several(1, () => 1.5);
	if (!round) throw new Error("No round");
	show([
		{
			...round,
			entries: round.entries.map((entry) => ({ ...entry, probs: null })),
		},
	]);
	expect(screen.queryByText("Who saw it coming")).toBeNull();
});
