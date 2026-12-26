// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ButtonExamples } from "./button-examples";

afterEach(cleanup);

it("switches the examples to compact and replaces disabled links with inert buttons", () => {
	render(<ButtonExamples />);
	fireEvent.click(screen.getByRole("checkbox", { name: "Compact" }));
	expect(screen.getByRole("link", { name: "Open market" }).dataset.size).toBe(
		"sm",
	);
	fireEvent.click(screen.getByRole("checkbox", { name: "Disabled" }));
	expect(screen.queryByRole("link")).toBeNull();
	expect(
		screen
			.getByRole("button", { name: "Open market" })
			.hasAttribute("disabled"),
	).toBe(true);
});

it("limits copies, selects one market status and resets the examples", () => {
	render(<ButtonExamples />);
	const add = screen.getByRole("button", { name: "Add a copy" });
	fireEvent.click(add);
	fireEvent.click(add);
	expect(add.hasAttribute("disabled")).toBe(true);
	fireEvent.click(screen.getByRole("button", { name: "Running" }));
	expect(screen.getByRole("button", { pressed: true }).textContent).toBe(
		"Running",
	);
	fireEvent.click(screen.getByRole("button", { name: "Reset" }));
	expect(screen.getByRole("button", { pressed: true }).textContent).toBe(
		"On sale",
	);
	expect(screen.getByText("3 copies")).toBeTruthy();
});
