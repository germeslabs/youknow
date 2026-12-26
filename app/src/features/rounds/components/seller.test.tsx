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
	expect(cells(first).slice(0, 2)).toEqual(["64%", "61%"]);
	expect(cells(first).slice(3)).toEqual(["72%", "56%", "−0.12"]);
	expect(cells(second).slice(0, 2)).toEqual(["50%", "80%"]);
	expect(cells(second).slice(3)).toEqual(["60%", "40%", "+0.31"]);
	expect(
		within(first).getByRole("img", {
			name: "Last 10 rounds: 5 all right, 3 partly right, 2 all wrong",
		}),
	).toBeTruthy();
	expect(
		within(first).getByRole("link", { name: "Seller A" }).getAttribute("href"),
	).toBe("#seller-a");
});

it("shows in red only what a seller promised without knowing", () => {
	render(<SellerRanking rows={sellerRowsExample} coinMark={() => null} />);
	expect(screen.getByText("61%").className).not.toContain("text-bad");
	expect(screen.getByText("80%").className).toContain("text-bad");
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
