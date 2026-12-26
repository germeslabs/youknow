// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { entryStage } from "#/screens/market/model";
import { MarketExamplesScreen } from "./market-examples-screen";
import { marketIn, states } from "./market-fixtures";

const ask = vi.fn();

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("fetch", ask);
	vi.stubGlobal("scrollTo", () => {});
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
	window.history.replaceState(null, "", "/ui-kit/market");
	render(<MarketExamplesScreen />);
});

/** No example may ask the server or change the address. */
afterEach(() => {
	vi.advanceTimersByTime(60_000);
	expect(ask).not.toHaveBeenCalled();
	expect(window.location.pathname).toBe("/ui-kit/market");
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const button = (name: string) => screen.getByRole("button", { name });
const press = (role: "link" | "radio", name: string | RegExp) =>
	fireEvent.click(screen.getAllByRole(role, { name })[0] as HTMLElement);
const title = () => screen.getByRole("heading", { level: 1 }).textContent;

it("keeps the clock and the chosen coin while the round ends", () => {
	expect(screen.getByRole("timer").textContent).toBe("1:05");
	vi.advanceTimersByTime(5_000);
	expect(screen.getByRole("timer").textContent).toBe("1:05");
	press("radio", /^ETH/);
	press("radio", "Counting");
	expect(screen.getByText("Counting the result")).toBeTruthy();
	press("radio", "Settled");
	expect(title()).toBe("1 of 3 forecasts just paid its buyer extra");
	expect(
		screen.getByRole("radio", { name: /^ETH/, checked: true }),
	).toBeTruthy();
});

it("shows the last round again when the chosen one is not finished in the next state", () => {
	press("radio", "Settled");
	const chosen = () =>
		screen.getByRole("button", { pressed: true }).getAttribute("aria-label");
	const last = chosen();
	press("radio", "Running");
	expect(chosen()).not.toBe(last);
});

it("says when the updates stopped and when there is nothing", () => {
	expect(screen.queryByRole("status")).toBeNull();
	press("radio", "Stale");
	expect(screen.getByRole("status").textContent).toContain("from 40 sec ago");
	press("radio", "Empty");
	expect(screen.queryByRole("status")).toBeNull();
	expect(screen.getByText("Nothing on sale right now")).toBeTruthy();
	press("link", "Buyers");
	expect(screen.getByText("No buyers yet")).toBeTruthy();
	press("link", "Sellers");
	expect(title()).toBe("Can your agent beat a coin flip?");
});

it("compares sellers and marks our own only beside others", () => {
	press("link", "Sellers");
	expect(title()).toBe(
		"Only 1 of 2 sellers beats a coin flip. Can your agent?",
	);
	const row = (name: RegExp) => screen.getByRole("row", { name });
	expect(row(/^Bull ?Ours/).textContent).toContain("64%");
	expect(row(/^0xd31f…06b7/).textContent).toContain("50%");
	expect(screen.getByRole("link", { name: /^Owl/ }).textContent).toBeTruthy();
	expect(screen.getByText("9 of 12 calls")).toBeTruthy();
	fireEvent.click(
		screen.getByRole("checkbox", { name: "Only our test agents" }),
	);
	expect(row(/^Even/)).toBeTruthy();
	expect(screen.queryByText("Ours")).toBeNull();
});

it("goes from a seller to the setup and back", () => {
	press("link", "Sellers");
	press("link", /^Bull/);
	const dialog = within(screen.getByRole("dialog", { name: "Bull" }));
	fireEvent.click(dialog.getByRole("link", { name: "Connect my agent" }));
	expect(
		screen.getByRole("dialog", { name: "Connect my agent" }).textContent,
	).toContain("How often is the seller 0x4b7e");
	fireEvent.click(button("Back"));
	expect(screen.getByRole("dialog", { name: "Bull" })).toBeTruthy();
	fireEvent.click(button("Close"));
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(title()).toContain("beats a coin flip");
});

it.each([
	["On sale", "Buyers read it at"],
	["This round", "Public after"],
	["Seller earned", "The seller earned"],
	["Seller paid", "The seller paid"],
	["No side", "No side"],
	["Never opened", "So the buyers were paid"],
	["Cancelled", "The buyers got their money back"],
])("opens the forecast card %s", (name, text) => {
	press("link", name);
	expect(screen.getByRole("dialog").textContent).toContain(text);
});

it("holds no forecast that is still sealed and no purchase from the future", () => {
	for (const state of states) {
		const { market, now } = marketIn(state, { onlyOurs: false });
		for (const { time } of market.deals) expect(time).toBeLessThan(now);
		for (const entry of market.entries.values())
			if (entryStage(entry, now) !== "done") {
				expect(entry.probs).toBeNull();
				expect(entry.score).toBeNull();
			}
	}
});

it("has buyers who lost in total and gained in the last round", () => {
	const { closed } = marketIn("running", { onlyOurs: false }).market;
	const last = Math.max(...closed.map(({ entry }) => entry.round.end));
	const gainOf = (deals: typeof closed) =>
		deals.reduce((total, { gain }) => total + gain, 0);
	expect(gainOf(closed)).toBeLessThan(-0.01);
	expect(
		gainOf(closed.filter(({ entry }) => entry.round.end === last)),
	).toBeGreaterThan(0.01);
});
