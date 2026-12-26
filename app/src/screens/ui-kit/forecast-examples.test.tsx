// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BuyerExample, SellerExample } from "./forecast-examples";

afterEach(cleanup);

/** By text: looking up a role on a page of this size takes most of a second. */
const click = (name: string) =>
	fireEvent.click(screen.getByText(name, { selector: "button" }));

it("leads a buyer from the sealed note to the result", () => {
	render(<BuyerExample onNotice={vi.fn()} />);
	expect(document.body.innerHTML).not.toMatch(/ETH (will|won’t) rise/);
	click("Buy for 5.00 USDC");
	click("Pay 5.00 USDC");
	click("Demo: reject");
	expect(screen.getByRole("alert").textContent).toContain(
		"Nothing was charged",
	);
	click("Buy for 5.00 USDC");
	click("Pay 5.00 USDC");
	click("Demo: confirm in the wallet");
	expect(screen.getByText("Your payment is on its way")).toBeTruthy();
	click("Demo: the network confirms");
	click("Demo: the round starts");
	expect(document.body.innerHTML).not.toMatch(/ETH (will|won’t) rise/);
	click("Open the forecast");
	expect(
		within(screen.getByRole("figure", { name: "Opened forecast" })).getByText(
			"Won’t rise",
		),
	).toBeTruthy();
	click("Demo: the round ends");
	expect(
		screen.getByRole("heading", { name: "You made 7.52 USDC" }),
	).toBeTruthy();
});

it("leads a seller without a wallet from one answer to the money", () => {
	render(<SellerExample onNotice={vi.fn()} />);
	fireEvent.change(screen.getByLabelText("Seller’s wallet"), {
		target: { value: "Not connected" },
	});
	const eth = within(screen.getByRole("region", { name: "ETH" }));
	fireEvent.click(eth.getByRole("button", { name: "Will rise" }));
	click("Next: price");
	click("Next: check");
	click("Log in, seal and put in 4.80 USDC");
	click("MetaMask");
	click("Demo: confirm in the wallet");
	expect(screen.getByText(/It is on its way/)).toBeTruthy();
	click("Demo: the network confirms");
	expect(screen.getByText("Your forecast is on sale")).toBeTruthy();
	click("Demo: start the round");
	click("Demo: end with right answers");
	expect(
		screen.getByRole("region", { name: "Your forecast was right" }),
	).toBeTruthy();
});

it("compares all nine returns and keeps the running forecast sealed for visitors", () => {
	render(<BuyerExample onNotice={vi.fn()} />);
	const title = "Will ETH and SOL rise from 14:00 to 14:55?";
	expect(screen.getByRole("heading", { name: title })).toBeTruthy();
	const table = within(screen.getByRole("table", { name: /What comes back/ }));
	expect(table.getAllByRole("cell")).toHaveLength(9);
	expect(table.getByText("12.52")).toBeTruthy();
	expect(table.getByText("0.72")).toBeTruthy();
	click("Demo: running without a purchase");
	expect(screen.getByText("Public at")).toBeTruthy();
	expect(screen.getByRole("heading", { name: title })).toBeTruthy();
	expect(
		screen.getByRole("figure", { name: "Sealed forecast" }).textContent,
	).not.toMatch(/%|will rise/i);
	expect(screen.queryByText("Buy for 5.00 USDC")).toBeNull();
	fireEvent.click(screen.getByText("Round 13"));
	expect(
		screen.getByRole("heading", { name: "Meridian was right about both" }),
	).toBeTruthy();
	expect(
		screen.getByRole("region", { name: "Finished, round 13" }),
	).toBeTruthy();
	expect(screen.getByRole("heading", { name: "One copy" })).toBeTruthy();
	expect(screen.queryByText(/your wallet/)).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "Finished rounds" }));
	expect(screen.getByText("Public at")).toBeTruthy();
});
