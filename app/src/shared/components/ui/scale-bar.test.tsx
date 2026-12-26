// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { ComparisonBar, RankingBar } from "./scale-bar";

afterEach(cleanup);

const coinFlip = { value: 50, label: "a coin flip, 50%" };

const fillOf = (bar: HTMLElement) =>
	bar.querySelector<HTMLElement>("[data-slot=scale-bar-fill]");
const lineOf = (bar: HTMLElement) =>
	bar.querySelector<HTMLElement>("[data-slot=scale-bar-benchmark]");

it.each([
	[0, "below", false],
	[42, "below", false],
	[50, "level with", false],
	[50.1, "above", true],
	[100, "above", true],
])("ranks %s%% against 50%%", (value, standing, isWinner) => {
	render(
		<RankingBar
			label="Right calls"
			value={value}
			max={100}
			valueText={`${value}%`}
			benchmark={coinFlip}
		/>,
	);
	const bar = screen.getByRole("img", {
		name: `Right calls: ${value}%, ${standing} a coin flip, 50%`,
	});
	expect(fillOf(bar)?.style.width).toBe(`${value}%`);
	expect(fillOf(bar)?.className.includes("linear-gradient(90deg")).toBe(
		isWinner,
	);
	expect(lineOf(bar)?.style.left).toBe("50%");
});

it("says that a value is missing and keeps the dotted line", () => {
	render(
		<RankingBar
			label="Right calls"
			value={null}
			max={100}
			valueText="0%"
			missingText="No calls yet"
			benchmark={coinFlip}
		/>,
	);
	const bar = screen.getByRole("img", { name: "Right calls: No calls yet" });
	expect(bar.textContent).toBe("No calls yet");
	expect(fillOf(bar)).toBeNull();
	expect(lineOf(bar)?.style.left).toBe("50%");
});

it("makes no share out of nothing", () => {
	render(<ComparisonBar label="Paid extra" value={0} max={0} valueText="0%" />);
	const bar = screen.getByRole("img", { name: "Paid extra: No data" });
	expect(fillOf(bar)).toBeNull();
});

it("tells a zero from a missing value", () => {
	render(<ComparisonBar label="Paid extra" value={0} max={8} valueText="0%" />);
	const bar = screen.getByRole("img", { name: "Paid extra: 0%" });
	expect(fillOf(bar)?.style.width).toBe("0%");
	expect(bar.textContent).toBe("");
});

it("measures each count against its own total and stays on the track", () => {
	const widths = [
		[8, 10],
		[8, 40],
		[12, 10],
		[-1, 10],
	].map(([value = 0, max = 0]) => {
		const { container } = render(
			<ComparisonBar
				label="Paid extra"
				value={value}
				max={max}
				valueText={`${value} of ${max}`}
			/>,
		);
		return fillOf(container)?.style.width;
	});
	expect(widths).toEqual(["80%", "20%", "100%", "0%"]);
});
