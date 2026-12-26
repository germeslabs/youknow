// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { EveryHour, SellerHistory, type SellerResult } from "./seller-results";

afterEach(cleanup);

const assets = [{ symbol: "ETH" }, { symbol: "SOL" }];
const right = { up: true, confidence: 70, right: true };
function result(rest: Partial<SellerResult> = {}): SellerResult {
	return {
		id: "1",
		assets,
		time: "12:00 to 12:55",
		price: 5_000_000n,
		back: 2_000_000n,
		outcome: { calls: 1, right: 1 },
		href: "#",
		...rest,
	};
}
const figure = (label: string) =>
	screen.getByText(label).nextElementSibling?.textContent;

it("counts only calls with a side in opened forecasts", () => {
	const results = [
		result({
			answers: [
				{ symbol: "ETH", call: { up: true, confidence: 55, right: false } },
				{ symbol: "SOL", call: right },
			],
		}),
		result({
			id: "2",
			time: "11:00 to 11:55",
			answers: [
				{ symbol: "ETH", call: right },
				{ symbol: "SOL", call: null },
			],
		}),
		result({ id: "3", time: "10:00 to 10:55", outcome: "never-opened" }),
	];
	render(<SellerHistory name="Meridian" results={results} />);
	expect(figure("Right about ETH")).toBe("1 of 1");
	expect(figure("Right about SOL")).toBe("1 of 1");
	expect(figure("Rounds")).toBe("3");
	expect(screen.getByText(/1 of 3 rounds never opened/)).toBeTruthy();
	cleanup();

	render(<EveryHour name="Meridian" results={results} />);
	const list = within(screen.getByRole("list"));
	expect(list.getByText("No side")).toBeTruthy();
	expect(list.getByText("Skipped")).toBeTruthy();
	expect(list.getAllByText("✓ Right")).toHaveLength(2);
});

it("draws the exact result, not the rounded amounts", () => {
	render(
		<SellerHistory
			name="Meridian"
			results={[
				result({ price: 1_005_000n, back: 1_005_000n }),
				result({ id: "2", time: "11:00 to 11:55", back: 6_000_000n }),
			]}
		/>,
	);
	const chart = screen.getByRole("img");
	expect(chart.getAttribute("aria-label")).toBe(
		"11:00: +1.00 USDC, 12:00: 0.00 USDC",
	);
	const [won, flat] = Array.from(
		chart.querySelectorAll<HTMLElement>("[style]"),
		(bar) => bar.style.height,
	);
	expect([won, flat]).toEqual(["46px", "0px"]);
	expect(figure("Won by buying all")).toBe("1.00");
});
