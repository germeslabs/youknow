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

function expectNextAction(name: string) {
	expect(document.activeElement).toBe(screen.getByRole("button", { name }));
}

it("leads a buyer from the sealed note to the result", () => {
	render(<BuyerExample onNotice={vi.fn()} />);
	expect(document.activeElement).toBe(document.body);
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
	expectNextAction("Demo: the round starts");
	click("Demo: the round starts");
	expectNextAction("Open the forecast");
	expect(document.body.innerHTML).not.toMatch(/ETH (will|won’t) rise/);
	click("Open the forecast");
	expectNextAction("Demo: the round ends");
	expect(screen.getByRole("figure", { name: "ETH won’t rise" })).toBeTruthy();
	click("Demo: the round ends");
	expectNextAction("Start over");
	expect(
		screen.getByRole("heading", { name: "You made 7.52 USDC" }),
	).toBeTruthy();
	click("Start over");
	expect(document.activeElement).toBe(screen.getByLabelText("Offer"));
});

it("leads a seller without a wallet from one answer to the money", () => {
	render(<SellerExample onNotice={vi.fn()} />);
	expect(document.activeElement).toBe(document.body);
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
	expectNextAction("Demo: start the round");
	expect(screen.getByText("Your forecast is on sale")).toBeTruthy();
	click("Demo: start the round");
	expectNextAction("Demo: end with right answers");
	click("Demo: end with right answers");
	expectNextAction("Sell again");
	expect(screen.getByRole("region", { name: "1 of 1 right" })).toBeTruthy();
	click("Sell again");
	expect(document.activeElement).toBe(
		screen.getByLabelText("Coins of the round"),
	);
});
