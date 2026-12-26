// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PaymentDemo } from "./wallet-transactions-examples";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	sessionStorage.clear();
});
function button(name: string | RegExp) {
	return screen.getByRole("button", { name });
}
function click(name: string | RegExp) {
	fireEvent.click(button(name));
}
function start(mode: string) {
	render(<PaymentDemo />);
	fireEvent.change(screen.getByRole("combobox", { name: "Demo scenario" }), {
		target: { value: mode },
	});
	click("Buy forecast");
	click(/MetaMask/);
}
it.each([
	["Payment failed", "The payment did not go through"],
	["Sold out", "Someone took the last copy"],
	["Payments paused", "Payments are paused"],
	["Success", "The copy is yours"],
])("shows %s after confirmation", (mode, title) => {
	start(mode);
	click("Pay 5.00 USDC");
	click("Confirm payment");
	expect(screen.getByRole("dialog", { name: title })).toBeTruthy();
	if (mode !== "Success")
		expect(screen.getByText(/Nothing was charged/)).toBeTruthy();
});
it("returns focus and reports rejection without submitting", async () => {
	start("Success");
	click("Pay 5.00 USDC");
	click("Reject");
	expect(screen.getByRole("alert").textContent).toContain(
		"Nothing was charged",
	);
	await waitFor(() =>
		expect(document.activeElement).toBe(button("Buy forecast")),
	);
	expect(sessionStorage.length).toBe(0);
});
it.each([
	["Wrong network", "Switch network"],
	["Insufficient balance", "Open Circle faucet demo"],
])("gates payment on %s", (mode, action) => {
	start(mode);
	expect(screen.queryByRole("button", { name: /Pay 5/ })).toBeNull();
	click(action);
	if (mode === "Insufficient balance") click("Simulate top-up and return");
	click("Change wallet");
	click(/Coinbase Wallet/);
	expect(screen.getByRole("dialog")).toBeTruthy();
});
it("records once and restores queued and sent payments outside the modal", () => {
	const write = vi.spyOn(Storage.prototype, "setItem");
	start("Pending");
	click("Pay 5.00 USDC");
	const confirm = button("Confirm payment");
	fireEvent.click(confirm);
	fireEvent.click(confirm);
	click("Close window");
	expect(screen.getByRole("status").textContent).toContain("queued");
	cleanup();
	render(<PaymentDemo />);
	click("View payment");
	expect(screen.queryByRole("button", { name: "Confirm payment" })).toBeNull();
	expect(write).toHaveBeenCalledTimes(1);
	click("Simulate sending");
	cleanup();
	render(<PaymentDemo />);
	click("View payment");
	click("Simulate success");
	click("Close window");
	expect(button("View receipt")).toBeTruthy();
});

it("returns from setup and connects without a login signature", () => {
	render(<PaymentDemo />);
	click("Buy forecast");
	click("I don’t have a wallet");
	expect(screen.getAllByRole("listitem")).toHaveLength(3);
	click("I have a wallet");
	click(/WalletConnect/);
	expect(
		screen.getByRole("dialog", { name: "Buy Meridian’s forecast?" }),
	).toBeTruthy();
	click("Pay 5.00 USDC");
	expect(screen.getByText("Confirm in WalletConnect")).toBeTruthy();
});
it("requires another review after a pause", () => {
	start("Payments paused");
	click("Pay 5.00 USDC");
	click("Confirm payment");
	click("Try again");
	expect(sessionStorage.length).toBe(0);
	click("Pay 5.00 USDC");
	click("Confirm payment");
	expect(
		screen.getByRole("dialog", { name: "The copy is yours" }),
	).toBeTruthy();
});
