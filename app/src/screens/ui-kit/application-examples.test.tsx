// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
	AssetPair,
	IntegrationLogo,
	PriceChange,
} from "#/features/product-display";
import { AppNavigation, WalletBalance } from "#/widgets/application-shell";
import { ApplicationExamples } from "./application-examples";

afterEach(cleanup);

it("keeps both menus in sync and opens deals from the wallet", () => {
	render(<ApplicationExamples />);
	const menus = screen.getAllByRole("navigation", { name: "Main" });
	const desktop = menus.at(0);
	const phone = menus.at(1);
	if (!desktop || !phone) throw new Error("Missing menus");
	fireEvent.click(within(phone).getByRole("link", { name: "Sell" }));
	expect(
		within(desktop).getByRole("link", { current: "page" }).textContent,
	).toBe("Sell a forecast");
	fireEvent.click(screen.getByRole("button", { name: "Log in" }));
	expect(document.activeElement).toBe(
		screen.getByRole("heading", { name: "Sell a forecast" }),
	);
	expect(screen.getAllByText("test USDC")).toHaveLength(1);
	fireEvent.click(
		screen.getByRole("button", { name: /15[.]00.*test USDC.*My deals/ }),
	);
	expect(
		within(phone).getByRole("link", {
			current: "page",
			name: /My deals.*1 active deal/,
		}),
	).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Log out" }));
	expect(screen.getByText(/Log in to see/)).toBeTruthy();
	expect(screen.queryByText("test USDC")).toBeNull();
	fireEvent.click(screen.getByRole("link", { name: "Know, home" }));
	expect(screen.queryByRole("link", { current: "page" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "Open market" }));
	expect(screen.getByRole("heading", { name: "Market" })).toBeTruthy();
});
it("leaves a click for a new tab to the browser", () => {
	const onNavigate = vi.fn();
	render(
		<AppNavigation
			current="market"
			hrefs={{ market: "#market", deals: "#deals" }}
			onNavigate={onNavigate}
			activeDeals={120}
		/>,
	);
	const deals = screen.getByRole("link", {
		name: /My deals.*120 active deals/,
	});
	expect(deals.textContent).toContain("99+");
	expect(fireEvent.click(deals, { ctrlKey: true })).toBe(true);
	expect(onNavigate).not.toHaveBeenCalled();
	expect(fireEvent.click(deals)).toBe(false);
	expect(onNavigate).toHaveBeenCalledWith("deals");
	expect(screen.queryByRole("link", { name: "Sellers" })).toBeNull();
});
it("does not show an unknown balance as zero", () => {
	render(<WalletBalance balance={null} onOpen={() => {}} />);
	const wallet = screen.getByRole("button", { name: /not known yet/ });
	expect(wallet.textContent).not.toContain("0");
});
it("preserves exact amounts, signs and the full wallet address", () => {
	render(<ApplicationExamples />);
	for (const text of [
		"9007199254740993.000001 USDC",
		"+0.21 USDC",
		"−3.26 USDC",
		"0.00 USDC",
		"−0.08%",
		"+1.24%",
		"0.00%",
		"0x4f1b…a2c8",
	])
		expect(screen.getByText(text)).toBeTruthy();
	expect(screen.getAllByText(/^0x[a-f0-9]{40}$/)).toHaveLength(2);
});
it("uses round symbols, hides decorative marks and normalizes negative zero", () => {
	render(
		<>
			<AssetPair assets={[{ symbol: "ABC" }, { symbol: "BTC" }]} />
			<PriceChange percent="-0.00" />
			<IntegrationLogo name="base" label="Base" />
		</>,
	);
	expect(screen.getByText("ABC and BTC")).toBeTruthy();
	expect(screen.getByText("0.00%")).toBeTruthy();
	expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Base");
});
