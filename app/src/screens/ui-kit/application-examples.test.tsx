// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
	AssetPair,
	IntegrationLogo,
	PriceChange,
} from "#/features/product-display";
import { ApplicationExamples } from "./application-examples";

afterEach(cleanup);

it("keeps both menus in sync and connects an agent from the header", () => {
	render(<ApplicationExamples />);
	// The first page has no menu at the bottom and offers the same action twice.
	expect(screen.getAllByRole("navigation", { name: "Main" })).toHaveLength(1);
	expect(
		screen.getAllByRole("button", { name: "Connect an agent" }),
	).toHaveLength(2);
	fireEvent.click(screen.getByRole("button", { name: "Watch the market" }));
	expect(document.activeElement).toBe(
		screen.getByRole("heading", { name: "Market" }),
	);
	const [desktop, phone] = screen.getAllByRole("navigation", { name: "Main" });
	if (!desktop || !phone) throw new Error("Missing menus");
	expect(within(phone).getAllByRole("link")).toHaveLength(2);
	fireEvent.click(within(phone).getByRole("link", { name: "Sellers" }));
	expect(
		within(desktop).getByRole("link", { current: "page" }).textContent,
	).toBe("Sellers");
	fireEvent.click(screen.getByRole("link", { name: "youknow, home" }));
	expect(screen.queryByRole("link", { current: "page" })).toBeNull();
	const [header] = screen.getAllByRole("button", { name: "Connect an agent" });
	if (!header) throw new Error("Missing button");
	fireEvent.click(header);
	expect(screen.getByRole("dialog", { name: "Connect an agent" })).toBeTruthy();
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
