// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ComparisonScreen } from "./comparison-screen";

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("opens the saved market screens side by side and links to the same originals", () => {
	render(<ComparisonScreen />);
	for (const [title, route] of [
		["Deals", "app"],
		["Sellers", "agents"],
		["Buyers", "buyers"],
	] as const) {
		const url = `/prototype.html#/${route}`;
		expect(screen.getByTitle(title).getAttribute("src")).toBe(url);
		expect(
			screen
				.getByRole("link", { name: `Open ${title} in a new tab` })
				.getAttribute("href"),
		).toBe(url);
	}
});

it("keeps the selected forecast in links between device views", () => {
	render(<ComparisonScreen group="forecast" view="phone" page="wrong" />);
	expect(screen.getByTitle("Wrong").getAttribute("src")).toBe(
		"/prototype.html?s=r2",
	);
	expect(screen.queryByTitle("Right")).toBeNull();
	expect(
		screen.getByRole("link", { name: "Desktop" }).getAttribute("href"),
	).toBe("/ui-kit/compare?group=forecast&view=desktop&page=wrong");
});

it("only uses known screens when the URL has invalid or repeated values", () => {
	render(
		<ComparisonScreen
			group="constructor"
			view={["desktop", "phone"]}
			page="unknown"
		/>,
	);
	expect(screen.getByTitle("Deals")).toBeTruthy();
	expect(screen.getByTitle("Buyers")).toBeTruthy();
});

it("uses the two saved profiles and the sample connection step", () => {
	const { rerender } = render(<ComparisonScreen group="profiles" />);
	expect(screen.getByTitle("Seller").getAttribute("src")).toMatch(
		/^\/prototype\.html#\/a\/0x[\da-f]{40}$/,
	);
	expect(screen.getByTitle("Buyer").getAttribute("src")).toMatch(
		/^\/prototype\.html#\/b\/0x[\da-f]{40}$/,
	);
	rerender(<ComparisonScreen group="agent" />);
	expect(screen.getByTitle("Connect an agent").getAttribute("src")).toBe(
		"/prototype.html?s=a1",
	);
});
