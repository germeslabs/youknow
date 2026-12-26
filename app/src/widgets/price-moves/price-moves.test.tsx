// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PriceMoves } from ".";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

it("has every number in the table and brings the prices of an hour to the pointer", () => {
	const { container } = render(
		<PriceMoves
			coins={[
				{
					asset: { symbol: "ETH" },
					hours: [
						{ time: "12:00", start: 2000, end: 2010 },
						{ time: "13:00", start: 2010, end: null },
					],
				},
			]}
		/>,
	);
	const table = within(screen.getByRole("table", { name: /ETH/ }));
	expect(table.getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
		"↑up 0.5%, 2,000 to 2,010",
		"No price, 2,010, no end price",
	]);
	const details = () => container.querySelector("[data-slot=price-details]");
	expect(details()).toBeNull();

	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
		new DOMRect(0, 0, 200, 100),
	);
	const chart = screen.getByRole("table").parentElement as HTMLElement;
	const point = (type: string, clientX: number, pointerType = "mouse") =>
		fireEvent(
			chart,
			Object.assign(new MouseEvent(type, { clientX, bubbles: true }), {
				pointerType,
			}),
		);
	point("pointermove", 20);
	expect(details()?.textContent).toContain("2,000 to 2,010");
	point("pointermove", 150);
	expect(details()?.textContent).toContain("no end price");
	point("pointerout", 0, "touch");
	expect(details()).not.toBeNull();
	point("pointerout", 0);
	expect(details()).toBeNull();
});
