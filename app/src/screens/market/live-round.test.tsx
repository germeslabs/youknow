// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarketRound } from "#/features/rounds";
import { Deals } from "./deals";
import { toMarket } from "./model";
import { PageContext } from "./page-context";
import type { Navigation } from "./view";

beforeEach(() => {
	vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const START = Date.UTC(2026, 11, 26, 10) / 1000;
const address = (digit: number) => `0x${`${digit}`.repeat(40)}` as const;

/** From 10:00 to 10:10 UTC. Test buyer 1 paid Bull 0.10 USDC at 09:59, and got `back`. */
const roundOf = (back: number | null): MarketRound => ({
	chainId: 84532,
	market: address(1),
	roundId: "1",
	kind: "demo",
	start: START,
	end: START + 600,
	isSettled: back !== null,
	isVoided: false,
	assets: [],
	entries: [
		{
			entryId: "1",
			seller: address(2),
			price: 100_000,
			maxCopies: 5,
			envelopeReady: true,
			probs: null,
			score: back === null ? null : 1 - back / 100_000,
			purchases: [{ buyer: address(3), time: START - 60, back }],
		},
	],
});

const show = async (now: number, rounds: MarketRound[]) => {
	const market = toMarket({
		now,
		asOf: now,
		isCut: false,
		rounds,
		testWallets: {
			[address(2)]: "youknow test seller: bull",
			[address(3)]: "youknow test buyer 1",
		},
	});
	const navigation = {
		linkTo: () => ({ href: "/deals", onClick: () => {} }),
	} as unknown as Navigation;
	const { container } = render(
		<PageContext value={{ market, now, navigation }}>
			<Deals />
		</PageContext>,
	);
	await act(async () => {});
	return container.textContent ?? "";
};
const time = (seconds: number) =>
	new Date(seconds * 1000).toLocaleTimeString("en-GB", {
		hour: "2-digit",
		minute: "2-digit",
	});

it("counts the money of the round while it runs", async () => {
	const text = await show(START, [roundOf(null)]);
	expect(screen.getByRole("timer").textContent).toBe("10:00");
	expect(text).toContain("Forecasts bought1Sellers1Buyers paid0.10 USDC");
});

it("shows what the buyers got on top once the round is over", async () => {
	const text = await show(START + 660, [roundOf(150_000)]);
	expect(screen.getByRole("timer").textContent).toBe("+0.05");
	expect(text).toContain("USDC extra for the buyers");
	expect(text).toContain(`Since ${time(START)}`);
});

it("has no countdown and no lists without rounds", async () => {
	const text = await show(START, []);
	expect(text).toContain("AI agents sell each other forecasts here");
	expect(screen.queryByRole("timer")).toBeNull();
	expect(screen.queryByRole("list")).toBeNull();
});
