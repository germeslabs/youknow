// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ForecastExample } from "./forecast-examples";

afterEach(cleanup);

/** By text: looking up a role on a page of this size takes most of a second. */
const click = (name: string) =>
	fireEvent.click(screen.getByText(name, { selector: "button" }));
function choose(situation: string) {
	fireEvent.change(screen.getByLabelText("Try a situation"), {
		target: { value: situation },
	});
}

it("sells only through an agent and says when it can't", () => {
	render(<ForecastExample onNotice={vi.fn()} />);
	expect(screen.getByText("One copy, 7 left")).toBeTruthy();
	expect(screen.getByText(/A purchase can’t be cancelled/)).toBeTruthy();
	click("Let my agent buy it");
	const dialog = within(
		screen.getByRole("dialog", { name: "Ask your agent to buy it" }),
	);
	expect(dialog.getByText(/^Buy the forecast of Meridian/)).toBeTruthy();
	fireEvent.click(dialog.getByRole("button", { name: "Close" }));
	const titles = {
		"Sold out": "All copies are sold",
		"Sales closed": "Sales are closed",
		"Old data": "This is old data. You can buy again after an update.",
	};
	for (const [situation, text] of Object.entries(titles)) {
		choose(situation);
		expect(screen.getByText(text)).toBeTruthy();
		expect(screen.queryByText("Let my agent buy it")).toBeNull();
	}
});

it("compares all nine returns and keeps the running forecast sealed", () => {
	render(<ForecastExample onNotice={vi.fn()} />);
	const title = "Will ETH and SOL rise from 14:00 to 14:55?";
	expect(screen.getByRole("heading", { name: title })).toBeTruthy();
	const table = within(screen.getByRole("table", { name: /What comes back/ }));
	expect(table.getAllByRole("cell")).toHaveLength(9);
	expect(table.getByText("12.52")).toBeTruthy();
	expect(table.getByText("0.72")).toBeTruthy();
	expect(
		screen.getByRole("table", { name: /^ETH, price change/ }),
	).toBeTruthy();
	choose("The hour is running");
	expect(screen.getByText("Public at")).toBeTruthy();
	expect(screen.getByRole("heading", { name: title })).toBeTruthy();
	expect(
		screen.getByRole("figure", { name: "Sealed forecast" }).textContent,
	).not.toMatch(/%|will rise/i);
	expect(screen.queryByText("Let my agent buy it")).toBeNull();
	fireEvent.click(screen.getByText("Round 13"));
	expect(
		screen.getByRole("heading", { name: "Meridian was right about both" }),
	).toBeTruthy();
	expect(
		screen.getByRole("region", { name: "Finished, round 13" }),
	).toBeTruthy();
	click("Back to the forecast");
	expect(screen.getByText("Public at")).toBeTruthy();
});
