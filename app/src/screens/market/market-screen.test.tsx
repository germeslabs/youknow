// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MarketScreen } from "./market-screen";

vi.mock("next/navigation", () => ({
	usePathname: () => window.location.pathname,
}));

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	window.history.replaceState(null, "", "/");
});

it.each(["deals", "buyers", "sellers"])(
	"keeps the connection link in the %s header from the first render",
	(tab) => {
		window.history.replaceState(null, "", `/${tab}`);
		vi.stubGlobal(
			"fetch",
			vi.fn(() => new Promise(() => {})),
		);
		const page = (
			<MarketScreen
				mcpAddress="https://example.invalid/api/mcp"
				snapshot={{
					now: 1700000000,
					asOf: null,
					testWallets: {},
					rounds: [],
					isCut: false,
				}}
			/>
		);
		const { rerender } = render(page);
		const header = screen.getByRole("banner");
		const link = within(header).getByRole("link", { name: "Connect my agent" });
		expect(link.getAttribute("href")).toBe(`/${tab}/connect`);
		expect(link.classList.contains("invisible")).toBe(false);
		expect(
			screen
				.getByRole("heading", { level: 1 })
				.closest("section")
				?.querySelector('a[href$="/connect"]'),
		).toBeNull();
		fireEvent.click(link);
		expect(window.location.pathname).toBe(`/${tab}/connect`);
		rerender(<MarketScreen {...page.props} />);
		expect(
			screen.getByRole("dialog", { name: "Connect my agent" }),
		).toBeTruthy();
	},
);
