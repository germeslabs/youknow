// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { paperFor } from "#/widgets/banknotes";
import { plateFor } from "#/widgets/banknotes/press";
import { BanknotesExamples } from "./banknotes-examples";

afterEach(cleanup);
it("uses sand, lilac and mint at the exact boundaries", () => {
	expect([64, 65, 74, 75].map(paperFor)).toEqual([60, 70, 70, 80]);
});
it("prints the same plate for a seller independently of rendering order", () => {
	const seller = { id: "0x1234", tier: 80 } as const;
	const first = plateFor(seller);
	expect(plateFor({ ...seller, id: "0xabcd" })).not.toEqual(first);
	expect(plateFor(seller)).toEqual(first);
});
function click(name: string) {
	fireEvent.click(screen.getByRole("button", { name }));
}
it("keeps calls out of sealed notes and supports two readable calls without canvas", () => {
	render(<BanknotesExamples />);
	click("0xD70E…7C24");
	expect(
		screen.getByRole("button", { pressed: true, name: "0xD70E…7C24" }),
	).toBeTruthy();
	const sealed = () => screen.getByRole("figure", { name: "Sealed forecast" });
	expect(sealed().textContent).toContain("Sealed");
	expect(sealed().innerHTML).not.toMatch(/ETH|SOL|71%|62%/);
	expect(screen.queryByRole("slider")).toBeNull();
	expect(sealed().textContent).toContain("+7.52");
	click("Open forecast");
	const slider = screen.getByRole("slider", { name: "ETH confidence" });
	expect([slider.getAttribute("min"), slider.getAttribute("max")]).toEqual([
		"50",
		"80",
	]);
	const eth = within(screen.getByRole("figure", { name: "ETH will rise" }));
	fireEvent.change(slider, {
		target: { value: 65 },
	});
	expect(eth.getByText("65%")).toBeTruthy();
	expect(eth.getByText("Right")).toBeTruthy();
	expect(
		within(screen.getByRole("figure", { name: "SOL won’t rise" })).getByText(
			"Wrong",
		),
	).toBeTruthy();
	click("Seal again");
	expect(screen.queryByText("65%")).toBeNull();
});
it("shows each large note state with readable text and independent paper tiers", () => {
	render(<BanknotesExamples />);
	const example = within(
		screen
			.getByRole("heading", { name: /Large forecast note/ })
			.closest("section") as HTMLElement,
	);
	const note = () => example.getByRole("figure");
	expect(within(note()).getAllByText("No answer yet")).toHaveLength(2);
	click("Sealed");
	expect(note().textContent).toContain("Opens at");
	expect(note().innerHTML).not.toMatch(/will rise|won’t rise|% sure/i);
	click("Sand and lilac");
	expect(
		Array.from(note().querySelectorAll("[data-paper]"), (el) =>
			el.getAttribute("data-paper"),
		),
	).toEqual(["70", "60"]);
	expect(note().textContent).toContain("To the seller");
	click("Mint, coupon torn off");
	expect(note().getAttribute("data-torn")).toBe("true");
	expect(note().textContent).toContain("+7.52");
	click("Never opened");
	expect(note().textContent).toContain("+8.00");
	expect(note().textContent).not.toContain("%");
	click("Cancelled");
	expect(within(note()).getByText("Cancelled")).toBeTruthy();
	expect(note().textContent).toContain("5.00");
});
