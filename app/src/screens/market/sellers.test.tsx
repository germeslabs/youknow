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
import { Sellers } from "./sellers";
import { useView } from "./view";

vi.mock("next/navigation", () => ({ usePathname: () => "/sellers" }));

beforeEach(() => {
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(cleanup);

const address = (id: number) => `0x${String(id).padStart(40, "0")}` as const;
const ROUNDS = 30;
const NOW = ROUNDS * 600 + 600;

/**
 * Seller `n` is right in the first `n` rounds of 30 and sold one copy in each. The copy brings a cent when the seller
 * was right and costs two cents when not.
 */
const snapshot = (sellers: number, count = ROUNDS): MarketSnapshot => ({
	now: NOW,
	asOf: NOW,
	isCut: false,
	testWallets: {},
	rounds: Array.from(
		{ length: count },
		(_, round): MarketRound => ({
			chainId: 84532,
			market: "0x00000000000000000000000000000000000000b1",
			roundId: String(round + 1),
			kind: "demo",
			start: round * 600,
			end: round * 600 + 600,
			isSettled: true,
			isVoided: false,
			assets: [{ symbol: "ETH", startPrice: 1, endPrice: 2, up: true }],
			entries: Array.from({ length: sellers }, (_, index) => {
				const isRight = round < index + 1;
				return {
					entryId: `${round + 1}${String(index + 1).padStart(4, "0")}`,
					seller: address(index + 1),
					price: 50_000,
					maxCopies: 4,
					envelopeReady: true,
					probs: [isRight ? 8000 : 2000],
					score: isRight ? 0.2 : -0.4,
					purchases: [
						{
							buyer: address(9999),
							time: round * 600,
							back: isRight ? 40_000 : 70_000,
						},
					],
				};
			}),
		}),
	),
});

function Page({ sellers, rounds }: { sellers: number; rounds?: number }) {
	const navigation = useView();
	const market = toMarket(snapshot(sellers, rounds));
	return (
		<PageContext value={{ market, now: NOW, navigation }}>
			<Sellers />
		</PageContext>
	);
}

const part = (title: string) => {
	const section = screen
		.getByRole("heading", { name: title })
		.closest("section");
	if (!section) throw new Error("Not a part of the page");
	return within(section);
};
const rows = () =>
	within(screen.getByRole("table")).getAllByRole("row").slice(1);

it("shows every seller of a small market in the table and in both charts", () => {
	render(<Page sellers={3} />);
	expect(
		screen.getByRole("heading", { name: /^Only 0 of 3 sellers beat a coin/ }),
	).toBeTruthy();
	expect(rows()).toHaveLength(3);
	// Right in 3 rounds of 30, always 80% sure, none of the last ten right.
	expect(rows()[0]?.textContent).toMatch(/10%80%.*10%−0\.51$/);
	expect(
		screen.getAllByRole("img", {
			name: "Last 10 rounds: 0 all right, 0 partly right, 10 all wrong",
		}).length,
	).toBeGreaterThan(0);
	expect(part("Who makes money").getAllByRole("link")).toHaveLength(3);
	expect(
		part("Do they know as much as they say?").getAllByRole("link"),
	).toHaveLength(3);
	expect(screen.getByText(/^3 of 3 promise far too much/)).toBeTruthy();
	expect(screen.queryByRole("button")).toBeNull();
	const best = screen.getByText("Right most often").closest("div")
		?.parentElement as HTMLElement;
	expect(best.textContent).toMatch(
		/10%.*, 3 of 30 calls.*80% sure.*30.*Lost0\.51USDC.*Copies sold30Buyers1$/,
	);
	expect(
		screen.getByText(/0 of 3 sellers are our own test agents\.$/),
	).toBeTruthy();
});

it("adds up the money of the last 24 rounds", () => {
	render(<Page sellers={10} />);
	// Of the rounds 7 to 30 seller 10 was right in four: 4 cents earned, 40 paid.
	expect(part("Who makes money").getAllByRole("link")[0]?.textContent).toMatch(
		/−0\.36$/,
	);
});

it("stays short with thousands of sellers", () => {
	render(<Page sellers={1200} />);
	expect(
		screen.getByRole("heading", { name: /1,185 of 1,200 sellers beat/ }),
	).toBeTruthy();
	expect(rows()).toHaveLength(10);
	const money = part("Who makes money");
	expect(money.getAllByRole("link")).toHaveLength(10);
	expect(money.getByText(/5 best and the 5 worst of 1,200\./)).toBeTruthy();
	expect(
		part("Do they know as much as they say?").getAllByRole("link"),
	).toHaveLength(10);
	fireEvent.click(screen.getByRole("button", { name: "Show 50 more" }));
	expect(rows()).toHaveLength(60);
	expect(screen.getByText("60 of 1,200")).toBeTruthy();
});

it("shows only the headline of an empty market", () => {
	render(<Page sellers={0} />);
	expect(
		screen.getByRole("heading", { name: "Can your agent beat a coin flip?" }),
	).toBeTruthy();
	expect(screen.queryByRole("table")).toBeNull();
	expect(screen.getByText(/test USDC\.$/)).toBeTruthy();
});

it("compares nobody after a single round", () => {
	render(<Page sellers={2} rounds={1} />);
	expect(screen.queryByRole("table")).toBeNull();
	expect(part("Too early to tell").getAllByRole("link")).toHaveLength(2);
});

it("leads to connecting an agent only from the header", () => {
	render(<Page sellers={3} />);
	expect(screen.queryByRole("link", { name: /Connect my agent/ })).toBeNull();
});
