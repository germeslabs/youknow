// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	newSellerExample,
	sellerCardExample,
	sellerRowsExample,
} from "./seller.example";
import { SellerCard } from "./seller-card";
import { SellerRanking } from "./seller-ranking";

beforeEach(() => {
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(cleanup);

const cells = (row: HTMLElement) =>
	within(row)
		.getAllByRole("cell")
		.map(({ textContent }) => textContent);

it("shows the last rounds, each coin, the money and the share of every seller", () => {
	render(<SellerRanking rows={sellerRowsExample} coinMark={() => null} />);
	const [, first, second] = screen.getAllByRole("row");
	if (!first || !second) throw new Error("The table has two sellers");
	expect(cells(first).slice(1)).toEqual([
		"72%18 of 25",
		"56%14 of 25",
		"0.12lost",
		"64%",
	]);
	expect(cells(second).slice(1)).toEqual([
		"60%9 of 15",
		"40%6 of 15",
		"0.31earned",
		"50%",
	]);
	expect(
		within(first).getByRole("img", {
			name: "Last 10 rounds: 5 all right, 3 partly right, 2 all wrong",
		}),
	).toBeTruthy();
	expect(
		within(first).getByRole("link", { name: "Seller A" }).getAttribute("href"),
	).toBe("#seller-a");
});

it("says what the numbers are worth", () => {
	const { container } = render(
		<SellerRanking rows={sellerRowsExample} range={40} coinMark={() => null} />,
	);
	expect(container.textContent).toContain("in the last 40 rounds.");
	expect(container.textContent).toContain("fewer than 100 calls for a coin");
	expect(container.textContent).toContain("1 of them are our own test agents.");
});

it("shows the record, the money and the offer of a seller", () => {
	const { container } = render(<SellerCard {...sellerCardExample} />);
	expect(container.textContent).toContain("64%of calls were right");
	expect(
		screen.getByRole("slider", { name: "32 right calls and 18 wrong calls" }),
	).toBeTruthy();
	expect(container.textContent).toContain("Lost, USDC0.12");
	expect(container.textContent).toContain(
		"On sale now for 0.08 USDC. 1 copy left, sales close in 1:35.",
	);
});

it("says so when a seller has no record and no offer", () => {
	const { container } = render(<SellerCard {...newSellerExample} />);
	expect(screen.getByText("Seller D has no finished calls yet")).toBeTruthy();
	expect(screen.queryByRole("slider")).toBeNull();
	expect(container.textContent).not.toContain("%");
	expect(container.textContent).not.toContain("On sale");
});
