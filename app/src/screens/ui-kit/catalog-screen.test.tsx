/// <reference types="vite/client" />
// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CatalogScreen } from "./catalog-screen";

beforeEach(() => {
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("links to each group on the page and to its standalone demo", () => {
	render(<CatalogScreen />);
	expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
	expect(
		screen.getByRole("link", { name: "Landing examples" }).getAttribute("href"),
	).toBe("/ui-kit/landing");
	expect(
		screen.getByRole("link", { name: "Market examples" }).getAttribute("href"),
	).toBe("/ui-kit/market");
	const index = screen.getByRole("navigation", { name: "Component groups" });
	const links = within(index).getAllByRole("link");
	expect(links).toHaveLength(8);
	for (const link of links) {
		const name = link.textContent;
		const group = screen.getByRole("region", { name });
		expect(link.getAttribute("href")).toBe(`#${group.id}`);
		expect(within(group).getByRole("link", { name }).getAttribute("href")).toBe(
			`/ui-kit/${group.id}`,
		);
		expect(within(group).getAllByRole("heading").length).toBeGreaterThan(0);
	}
});

it("lists every shared UI component by its exported name", () => {
	const modules = import.meta.glob<object>(
		[
			"../../shared/components/ui/*.tsx",
			"!../../shared/components/ui/*.test.tsx",
		],
		{ eager: true },
	);
	const names = Object.values(modules)
		.flatMap((mod) => Object.keys(mod))
		.filter((name) => /^[A-Z]/.test(name));
	render(<CatalogScreen />);
	const listed = screen
		.getAllByRole("list", { name: "Components" })
		.flatMap((list) =>
			within(list)
				.getAllByRole("listitem")
				.map((item) => item.textContent),
		);
	expect(listed.sort()).toEqual(names.sort());
});

it("keeps the controls in different examples independent", () => {
	render(<CatalogScreen />);
	const buttons = within(screen.getByRole("region", { name: "Buttons" }));
	const fields = within(screen.getByRole("region", { name: "Form controls" }));
	fireEvent.click(buttons.getByRole("checkbox", { name: "Disabled" }));
	expect(
		buttons
			.getByRole("button", { name: "Open market" })
			.hasAttribute("disabled"),
	).toBe(true);
	const search = fields.getByRole("searchbox", { name: "Find a seller" });
	expect(search.hasAttribute("disabled")).toBe(false);
	fireEvent.change(search, { target: { value: "Slow" } });
	expect(fields.getByText("Slowhand")).toBeTruthy();
	fireEvent.click(fields.getByRole("checkbox", { name: "Disable all" }));
	for (const field of ["Name of the file", "File format"]) {
		expect(fields.getByLabelText(field).hasAttribute("disabled")).toBe(true);
	}
});
