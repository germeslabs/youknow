// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PurchaseHistory } from "./purchase-history";
import { purchaseHistoryExample } from "./purchase-history.example";

afterEach(cleanup);
const rows = () =>
	screen.getAllByRole("listitem").map(({ textContent }) => textContent);

it("lists what came back and counts the purchases that wait", () => {
	render(<PurchaseHistory {...purchaseHistoryExample} />);
	expect(
		screen.getByText("Last finished purchases, 1 more is waiting"),
	).toBeTruthy();
	expect(rows()).toEqual([
		"10:08from Bear0.06 back of 0.10",
		"09:58from Bull0.15 back of 0.10",
	]);
});

it("shows the waiting purchases while nothing is finished", () => {
	const items = purchaseHistoryExample.items
		.slice(0, 1)
		.map((item) => ({ ...item, back: null }));
	render(<PurchaseHistory items={items} waiting={1} />);
	expect(screen.getByText("Purchases")).toBeTruthy();
	expect(rows()).toEqual(["10:08from Bear0.10 paid, not finished"]);
});
