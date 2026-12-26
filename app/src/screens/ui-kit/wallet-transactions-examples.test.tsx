// @vitest-environment jsdom

import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DepositPreview, PaymentDemo } from "./wallet-transactions-examples";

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
	[
		"Escape",
		() => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }),
	],
	["the close button", () => click("Close")],
])("keeps waiting for the wallet after %s", (_, close) => {
	start("Success");
	click("Pay 5.00 USDC");
	close();
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(screen.getByRole("status").textContent).toContain(
		"Waiting for your wallet",
	);
	expect(screen.queryByText(/Nothing was charged/)).toBeNull();
	expect(screen.queryByRole("button", { name: "Buy forecast" })).toBeNull();

	click("Back to payment");
	expect(screen.getByText("Confirm in MetaMask")).toBeTruthy();
	click("Confirm payment");
	expect(
		screen.getByRole("dialog", { name: "The copy is yours" }),
	).toBeTruthy();
});
it("moves the focus into a new step and shows its heading", () => {
	start("Success");
	const dialog = screen.getByRole("dialog");
	dialog.scrollTop = 118;
	click("Pay 5.00 USDC");
	expect(document.activeElement).toBe(
		screen.getByRole("group", { name: "Pay 5.00 USDC" }),
	);
	expect(dialog.scrollTop).toBe(0);
});
it("goes on in memory when the storage refuses", () => {
	const refuse = () => {
		throw new DOMException("Denied", "SecurityError");
	};
	vi.spyOn(Storage.prototype, "getItem").mockImplementation(refuse);
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(refuse);
	vi.spyOn(Storage.prototype, "removeItem").mockImplementation(refuse);
	start("Pending");
	click("Pay 5.00 USDC");
	click("Confirm payment");
	click("Close window");
	click("View payment");
	click("Simulate sending");
	click("Simulate success");
	click("Close window");
	click("Reset demo");
	expect(button("Buy forecast")).toBeTruthy();
});
it.each([
	["Slow payment", /longer than usual/],
	["Status unavailable", /We can’t check it now/],
])("says so in the window and on the page: %s", (mode, text) => {
	start(mode);
	click("Pay 5.00 USDC");
	click("Confirm payment");
	expect(screen.getByRole("status").textContent).toMatch(text);
	click("Close window");
	cleanup();
	render(<PaymentDemo />);
	expect(screen.getByRole("status").textContent).toMatch(text);
	expect(screen.queryByText(/Nothing was charged/)).toBeNull();
	expect(screen.queryByRole("button", { name: "Buy forecast" })).toBeNull();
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
	// Both presses arrive before the window shows the next step and takes the button away.
	act(() => {
		confirm.click();
		confirm.click();
	});
	expect(write).toHaveBeenCalledTimes(1);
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
	expect(screen.getByRole("link", { name: "Get MetaMask" })).toBeTruthy();
	click("Back");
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
it.each([
	["Payment failed", /so there is time/],
	["Payments paused", /did not take yours/],
])("says where the money is: %s", (mode, text) => {
	start(mode);
	click("Pay 5.00 USDC");
	click("Confirm payment");
	expect(screen.getByText(text)).toBeTruthy();
	expect(screen.getByText("20.00 test USDC")).toBeTruthy();
	expect(screen.getByText("still in your wallet")).toBeTruthy();
});
it("asks for the deposit in one signature and then waits", () => {
	render(<DepositPreview />);
	click("Preview deposit");
	expect(screen.getByRole("dialog", { name: "Put in 4.80 USDC" })).toBeTruthy();
	expect(screen.getByText("3 copies, 1.00 USDC each")).toBeTruthy();
	click("Simulate a signature");
	expect(
		screen.getByRole("dialog", { name: "Sealing your forecast" }),
	).toBeTruthy();
	expect(screen.getByText("It is on sale")).toBeTruthy();
});
