// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColumnChart } from "./column-chart";

afterEach(cleanup);

const column = (label: string, value: number) => ({
	id: label,
	value,
	valueText: value.toFixed(2),
	label,
	name: `Round ${label}: ${value.toFixed(2)} USDC`,
});

const heights = (container: HTMLElement) =>
	[
		...container.querySelectorAll<HTMLElement>("[data-slot=column-chart-bar]"),
	].map((bar) => bar.style.height);

it("marks one column and reports the id of another", () => {
	const change = vi.fn();
	render(
		<ColumnChart
			label="Extra by round"
			items={[column("10:00", 0), column("10:10", 0.2), column("10:20", 0.4)]}
			value="10:20"
			onValueChange={change}
		/>,
	);
	expect(screen.getByRole("group", { name: "Extra by round" })).toBeTruthy();
	expect(
		screen
			.getAllByRole("button", { pressed: true })
			.map((button) => button.getAttribute("aria-label")),
	).toEqual(["Round 10:20: 0.40 USDC"]);
	fireEvent.click(screen.getByRole("button", { name: /10:10/ }));
	expect(change.mock.calls).toEqual([["10:10"]]);
});

it("compares the heights and keeps a tick for a zero", () => {
	const { container } = render(
		<ColumnChart
			label="Extra"
			items={[column("a", 0), column("b", 0.2), column("c", 0.4)]}
			value="c"
			onValueChange={() => {}}
		/>,
	);
	expect(heights(container)).toEqual(["4px", "85px", "170px"]);
});

it.each([
	["zero", [0, 0], "4px"],
	["the same", [0.3, 0.3], "170px"],
])("draws columns that are all %s alike", (_, values, height) => {
	const { container } = render(
		<ColumnChart
			label="Extra"
			items={values.map((value, i) => column(`${i}`, value))}
			value="0"
			onValueChange={() => {}}
		/>,
	);
	expect(heights(container)).toEqual([height, height]);
});

it("draws nothing without columns", () => {
	const { container } = render(
		<ColumnChart label="Extra" items={[]} value="" onValueChange={() => {}} />,
	);
	expect(container.innerHTML).toBe("");
});
