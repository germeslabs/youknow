// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarketRound } from "#/features/rounds";
import { Buyers } from "./buyers";
import { useCard } from "./cards";
import { toMarket } from "./model";
import { PageContext } from "./page-context";
import { type Navigation, pathOf, type View } from "./view";

beforeEach(() => {
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(cleanup);

const START = Date.UTC(2026, 11, 26, 10) / 1000;
const address = (digit: number) => `0x${`${digit}`.repeat(40)}` as const;
const [buyer, other] = [address(3), address(4)];

/** Purchases at 0.10 USDC from one seller, each in a round of its own. */
const marketOf = (purchases: { from: string; back: number | null }[]) => {
	const now = START + purchases.length * 600;
	const rounds = purchases.map(
		({ from, back }, i): MarketRound => ({
			chainId: 84532,
			market: address(1),
			roundId: `${i + 1}`,
			kind: "demo",
			start: START + i * 600,
			end: START + (i + 1) * 600,
			isSettled: back !== null,
			isVoided: false,
			assets: [],
			entries: [
				{
					entryId: `${i + 1}`,
					seller: address(2),
					price: 100_000,
					maxCopies: 5,
					envelopeReady: true,
					probs: null,
					score: back === null ? null : 1 - back / 100_000,
					purchases: [{ buyer: from as `0x${string}`, time: START + i, back }],
				},
			],
		}),
	);
	return toMarket({
		now,
		asOf: now,
		isCut: false,
		rounds,
		testWallets: { [address(2)]: "youknow test seller: bull" },
	});
};
const navigation = {
	linkTo: ({ card }: Partial<View>) => ({
		href: pathOf({ tab: "buyers", card: card ?? null, isConnecting: false }),
		onClick: () => {},
	}),
} as unknown as Navigation;
function Card() {
	return useCard({ kind: "buyer", key: buyer })?.content;
}
const show = (market: ReturnType<typeof marketOf>, isCard = false) =>
	render(
		<PageContext value={{ market, now: market.now, navigation }}>
			{isCard ? <Card /> : <Buyers />}
		</PageContext>,
	);
const purchases = () =>
	screen
		.getAllByRole("listitem")
		.map(({ textContent }) => textContent ?? "")
		.filter((text) => text.includes("from Bull"))
		.map((text) => text.replace(/^.*from Bull/, ""));

it("lists the last three results of a buyer and only counts the waiting purchase", () => {
	const market = marketOf(
		[150_000, 0, 60_000, 150_000, null].map((back) => ({ from: buyer, back })),
	);
	show(market, true);
	expect(
		screen.getByText("Last finished purchases, 1 more is waiting"),
	).toBeTruthy();
	expect(purchases()).toEqual([
		"0.15 back of 0.10",
		"0.06 back of 0.10",
		"0.00 back of 0.10",
	]);
	expect(screen.getByText("0.15 back").className).toContain("text-good");
	expect(screen.getByText("0.06 back").className).not.toContain("text-good");
});

it("never shows a waiting purchase as lost money", () => {
	show(marketOf([{ from: buyer, back: null }]), true);
	expect(purchases()).toEqual(["0.10 paid, not finished"]);
	expect(screen.queryByText(/back/)).toBeNull();
});

it("lists the buyer with the best result first", () => {
	show(
		marketOf([
			{ from: buyer, back: 60_000 },
			{ from: other, back: 150_000 },
		]),
	);
	const links = within(screen.getByRole("table"))
		.getAllByRole("link")
		.map((link) => link.getAttribute("href"))
		.filter((href) => href?.includes("/buyer-"));
	expect(links).toEqual([`/buyers/buyer-${other}`, `/buyers/buyer-${buyer}`]);
});

it("names no best buyer before a purchase is finished", () => {
	show(marketOf([{ from: buyer, back: null }]));
	expect(screen.queryByText("Best result")).toBeNull();
	expect(within(screen.getByRole("table")).getAllByRole("link")).toHaveLength(
		1,
	);
});
