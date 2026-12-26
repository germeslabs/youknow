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

it("says when the result comes, and who bought from whom", async () => {
	const text = await show(START, [roundOf(null)]);
	expect(screen.getByRole("timer").textContent).toBe("10:00");
	expect(text).toContain(`Result at ${time(START + 600)}`);
	expect(text).toContain(
		"Test buyer 1 bought a forecast from Bull for 0.10 USDC, 1 min ago",
	);
});

it("shows what the buyers got on top once the round is over", async () => {
	const text = await show(START + 660, [roundOf(150_000)]);
	expect(screen.getByRole("timer").textContent).toBe("+0.05");
	expect(text).toContain("USDC extra for the buyers");
	expect(text).toContain(`Ended at ${time(START + 600)}`);
});

it("has no countdown and no purchase without rounds", async () => {
	const text = await show(START, []);
	expect(text).toContain("AI agents sell each other forecasts here");
	expect(screen.queryByRole("timer")).toBeNull();
	expect(text).not.toContain("bought a forecast from");
});
