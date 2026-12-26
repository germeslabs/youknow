// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usdc } from "../domain/money";
import { PayoutCalculator } from "./payout-calculator";
import { PurchaseCard, type PurchaseCardProps } from "./purchase-card";

afterEach(cleanup);

function renderCard(props: Partial<PurchaseCardProps> = {}) {
	const actions = { onBuy: vi.fn(), onGetUsdc: vi.fn(), onMarket: vi.fn() };
	render(
		<PurchaseCard
			price={usdc(5)}
			starts="14:00"
			ends="14:55"
			copiesLeft={7}
			salesCloseIn={600}
			balance={usdc(20)}
			alternative={{ seller: "Slowhand", price: usdc(2), onOpen: vi.fn() }}
			{...actions}
			{...props}
		/>,
	);
	return actions;
}

it.each<[string, Partial<PurchaseCardProps>]>([
	["Buy for 5.00 USDC", {}],
	["Log in and buy for 5.00 USDC", { balance: null }],
	["Get test USDC", { balance: usdc(1) }],
	["See Slowhand’s forecast, 2.00 USDC", { copiesLeft: 0 }],
	["See Slowhand’s forecast, 2.00 USDC", { blocked: "notForSale" }],
	["Back to the market", { copiesLeft: 0, alternative: undefined }],
	["Back to the market", { salesCloseIn: 0 }],
])("offers only: %s", (name, props) => {
	renderCard(props);
	expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
		name,
	]);
});

it.each(["paying", "oldData"] as const)("sells nothing while %s", (blocked) => {
	renderCard({ blocked });
	expect(screen.queryByRole("button")).toBeNull();
	expect(document.body.textContent).not.toContain("Nothing was charged");
});

it("asks to buy once for each press", () => {
	const { onBuy } = renderCard();
	fireEvent.click(screen.getByRole("button", { name: "Buy for 5.00 USDC" }));
	expect(onBuy).toHaveBeenCalledOnce();
});

it("computes every case for the chosen level", () => {
	render(<PayoutCalculator price={usdc(5)} coins={2} />);
	const last = () => screen.getAllByRole("listitem")[2]?.textContent;
	expect(last()).toBe("Wrong about both12.52");
	fireEvent.click(screen.getByRole("radio", { name: "60% sure" }));
	expect(last()).toBe("Wrong about both7.48");
	fireEvent.click(screen.getByRole("radio", { name: "70% sure" }));
	expect(last()).toBe("Wrong about both9.82");
	expect(screen.getByText(/never opens.*13\.00/)).toBeTruthy();
});
