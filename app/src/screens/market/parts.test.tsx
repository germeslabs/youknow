// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it } from "vitest";
import { type Account, toMarket } from "./model";
import { PageContext } from "./page-context";
import { SellerBars } from "./parts";

afterEach(cleanup);

const often = "0x00000000000000000000000000000000000000a1";
const seldom = "0x00000000000000000000000000000000000000b2";

const account = (address: string, name: string): Account => ({
	address,
	name,
	isOurs: false,
	entries: [],
	sold: [],
	bought: [],
	calls: 0,
	rightCalls: 0,
	share: 0,
	sure: 0,
	coins: new Map(),
});

function renderBars(rows: ComponentProps<typeof SellerBars>["rows"]) {
	const market = toMarket({
		now: 10_000,
		asOf: 10_000,
		isCut: false,
		rounds: [],
		testWallets: {},
	});
	market.accounts.set(often, account(often, "Seller A"));
	market.accounts.set(seldom, account(seldom, "Seller B"));
	const nothing = () => {};
	render(
		<PageContext
			value={{
				market,
				now: 10_000,
				navigation: {
					view: { tab: "buyers", card: null, isConnecting: false },
					linkTo: ({ card }) => ({
						href: `/${card?.kind}/${card?.key}`,
						onClick: nothing,
					}),
					isDeep: () => false,
					back: nothing,
					close: nothing,
				},
			}}
		>
			<SellerBars rows={rows} />
		</PageContext>,
	);
	return screen.getAllByRole("link");
}

const widthIn = (row: HTMLElement | undefined) =>
	row?.querySelector<HTMLElement>("[data-slot=scale-bar-fill]")?.style.width;

it("draws how often a seller paid extra, whatever the amount", () => {
	const [first, second] = renderBars([
		{ seller: often, deals: 10, extra: 8, gain: 0.12 },
		{ seller: seldom, deals: 5, extra: 2, gain: 0.9 },
	]);
	expect(first?.textContent).toBe("Seller A8 of 10 deals80%paid extra+0.12");
	expect(second?.textContent).toBe("Seller B2 of 5 deals40%paid extra+0.90");
	expect([widthIn(first), widthIn(second)]).toEqual(["80%", "40%"]);
	expect(first?.getAttribute("href")).toBe(`/seller/${often}`);
});

it("shows no percentage for a seller without deals", () => {
	const [row] = renderBars([{ seller: often, deals: 0, extra: 0, gain: 0 }]);
	expect(row?.textContent).not.toContain("%");
	expect(widthIn(row)).toBeUndefined();
});
