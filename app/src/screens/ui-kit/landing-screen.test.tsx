// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LandingScreen } from "./landing-screen";

afterEach(cleanup);

it("shows confidence and coupons only on the opened note", () => {
	render(<LandingScreen />);
	const choose = screen.getByRole("combobox", { name: "State" });
	for (const state of ["sealed", "never", "blank", "cancelled"]) {
		fireEvent.change(choose, { target: { value: state } });
		const figure = screen.getByRole("figure");
		expect(figure.textContent).not.toMatch(/%|USDC|Refund|will rise/);
	}
	fireEvent.change(choose, { target: { value: "opened" } });
	const note = within(screen.getByRole("figure"));
	expect(note.getByText("Refund").parentElement?.textContent).toBe(
		"Refund5.00 USDC",
	);
	expect(
		note.getByText("From the seller’s deposit").parentElement?.textContent,
	).toBe("From the seller’s deposit7.52 USDC");
});

it("switches paper at both confidence boundaries", () => {
	render(<LandingScreen />);
	const range = screen.getByRole("slider", { name: "How sure the seller is" });
	for (const [confidence, paper] of [
		[64, "sand"],
		[65, "lilac"],
		[74, "lilac"],
		[75, "mint"],
	] as const) {
		fireEvent.change(range, { target: { value: String(confidence - 51) } });
		expect(range.getAttribute("aria-valuetext")).toBe(`${confidence}% sure`);
		expect(range.closest(`.bg-paper-${paper}`)).not.toBeNull();
	}
});

it("keeps the guided selection across steps and leaves the quick command independent", async () => {
	render(<LandingScreen />);
	const open = screen.getByRole("button", { name: "Guided example" });
	open.focus();
	fireEvent.click(open);
	const guided = within(
		screen.getByRole("dialog", { name: "Agent walkthrough" }),
	);
	const click = (name: string) =>
		fireEvent.click(guided.getByRole("button", { name }));
	fireEvent.click(guided.getByRole("radio", { name: "Codex" }));
	click("Next");
	guided.getByText(/wallet on Base Sepolia/);
	click("Back");
	expect(
		guided.getByRole("radio", { name: "Codex", checked: true }),
	).toBeTruthy();
	guided.getByText(/codex mcp add/);
	click("Next");
	click("Next");
	fireEvent.click(guided.getByRole("radio", { name: "Sell a forecast" }));
	guided.getByText(/deposit for selling/);
	click("Done");
	await waitFor(() => expect(document.activeElement).toBe(open));
	fireEvent.click(screen.getByRole("button", { name: "Connect your agent" }));
	const quick = within(
		screen.getByRole("dialog", { name: "Connect your agent" }),
	);
	quick.getByRole("radio", { name: "Claude Code", checked: true });
	expect(quick.queryByRole("button", { name: "Next" })).toBeNull();
});
