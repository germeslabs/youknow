// @vitest-environment jsdom

import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarketRound } from "#/features/rounds";
import { Deals } from "./deals";
import { toMarket } from "./model";
import { PageContext } from "./page-context";
import { type Navigation, pathOf, type View } from "./view";

let isPhone = false;
const listeners = new Set<() => void>();
const resize = (next: boolean) =>
	act(() => {
		isPhone = next;
		for (const listener of listeners) listener();
	});

beforeEach(() => {
	isPhone = false;
	vi.stubGlobal("matchMedia", () => ({
		get matches() {
			return isPhone;
		},
		addEventListener: (_: string, run: () => void) => listeners.add(run),
		removeEventListener: (_: string, run: () => void) => listeners.delete(run),
	}));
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
const roundOf = (number: number, back: number): MarketRound => ({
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
			probs: [],
			score: 1 - back,
			purchases: [
				{ buyer: address(3), time: START, back: Math.round(back * 1e6) },
			],
		},
	],
});

const pageOf = (count: number, backOf: (number: number) => number) => {
	const now = START + count * 600 + 60;
	const rounds = Array.from({ length: count }, (_, i) =>
		roundOf(i + 1, backOf(i + 1)),
	);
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
	return (
		<PageContext value={{ market, now, navigation }}>
			<Deals />
		</PageContext>
	);
};

const columns = () => screen.getAllByRole("button", { name: /^Round that/ });
const chosen = () => {
	const pressed = screen.getAllByRole("button", { pressed: true });
	expect(pressed).toHaveLength(1);
	return pressed[0]?.getAttribute("aria-label");
};
/** The amount of round N is 0.N USDC, so every column has its own. */
const extra = (number: number) => 1 + number / 10;

it("shows the details of the last round, then of the chosen one", () => {
	render(pageOf(3, extra));
	expect(chosen()).toContain("0.30 USDC extra");
	expect(screen.getByText("1.30 back of 1.00")).toBeTruthy();
	fireEvent.click(columns()[1] as HTMLElement);
	expect(chosen()).toContain("0.20 USDC extra");
	expect(screen.getByText("1.20 back of 1.00")).toBeTruthy();
	expect(screen.queryByText("1.30 back of 1.00")).toBeNull();
});

it("keeps the choice by round until the round leaves the ten", () => {
	const { rerender } = render(pageOf(10, extra));
	fireEvent.click(columns()[1] as HTMLElement);
	expect(chosen()).toContain("0.20 USDC extra");
	rerender(pageOf(11, extra));
	expect(columns()).toHaveLength(10);
	expect(chosen()).toContain("0.20 USDC extra");
	rerender(pageOf(12, extra));
	expect(chosen()).toContain("1.20 USDC extra");
	expect(screen.getByText("2.20 back of 1.00")).toBeTruthy();
});

it("follows the last round when a phone has no room for the chosen one", () => {
	render(pageOf(10, extra));
	fireEvent.click(columns()[0] as HTMLElement);
	expect(chosen()).toContain("0.10 USDC extra");
	resize(true);
	expect(columns()).toHaveLength(6);
	expect(chosen()).toContain("1.00 USDC extra");
	expect(screen.getByText("2.00 back of 1.00")).toBeTruthy();
});

it("hides what a phone has no room for already in the page from the server", () => {
	document.body.innerHTML = renderToStaticMarkup(pageOf(10, extra));
	const hidden = columns().filter(({ className }) =>
		className.includes("max-md:hidden"),
	);
	expect(columns()).toHaveLength(10);
	expect(hidden).toHaveLength(4);
	document.body.innerHTML = "";
});

it("promises nothing when no round paid extra", () => {
	const { container } = render(pageOf(2, () => 0.5));
	expect(columns()).toHaveLength(2);
	expect(screen.queryByText(/These paid the most/)).toBeNull();
	for (const bar of container.querySelectorAll<HTMLElement>(
		"[data-slot=column-chart-bar]",
	))
		expect(bar.style.height).toBe("4px");
});

it("leaves the section out without finished rounds", () => {
	render(pageOf(0, extra));
	expect(screen.queryByText("Extra paid to buyers, by round")).toBeNull();
});

it("links each highlight to its own forecast", () => {
	render(pageOf(3, extra));
	const link = () =>
		screen
			.getByText(/ back of 1\.00$/)
			.closest("a")
			?.getAttribute("href");
	expect(link()).toBe("/deals/forecast-3-111111");
	fireEvent.click(columns()[0] as HTMLElement);
	expect(link()).toBe("/deals/forecast-1-111111");
});
