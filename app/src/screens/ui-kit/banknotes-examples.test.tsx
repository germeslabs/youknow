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
it("distinguishes every result by text alone", () => {
	render(<BanknotesExamples />);
	for (const [button, heading] of [
		["Both right", "You paid 2.94 USDC"],
		["One right", "You made 0.21 USDC"],
		["Both wrong", "You made 7.52 USDC"],
		["Never opened", "You made 8.00 USDC"],
		["Waiting", "Your 5.00 USDC is safe"],
		["Cancelled", "You got all 5.00 USDC back"],
	] as const) {
		click(button);
		expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
		if (button === "Never opened" || button === "Cancelled")
			expect(
				within(
					screen.getByRole("figure", { name: /Never opened|Cancelled/ }),
				).getByText(button),
			).toBeTruthy();
	}
});
