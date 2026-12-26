"use client";

import { createContext, use, useSyncExternalStore } from "react";
import type { PriceSeries } from "#/features/prices";
import { clock } from "./format";
import type { Account, Market } from "./model";
import type { Navigation } from "./view";

type Page = {
	market: Market;
	/** Seconds since 1970, a new value every second. */
	now: number;
	navigation: Navigation;
	/** Shown instead of the prices from the server, which are then not asked for: the examples of the UI kit. */
	prices?: PriceSeries;
};

export const PageContext = createContext<Page | null>(null);

export function usePage(): Page {
	const page = use(PageContext);
	if (!page) throw new Error("Outside of the market screen");
	return page;
}

const never = () => () => {};

/** Prints times in the zone of the visitor. The server does not know it, so its HTML has UTC. */
export function useClock() {
	const zone = useSyncExternalStore(
		never,
		() => undefined,
		() => "UTC",
	);
	const { now } = usePage().market;
	return (time: number, seconds = false) =>
		clock(time, { now, seconds, ...(zone && { zone }) });
}

/** The account must exist: the caller got its address from the same market. */
export function useAccounts() {
	const { accounts } = usePage().market;
	return (address: string): Account => {
		const account = accounts.get(address);
		if (!account) throw new Error("An address outside of the market");
		return account;
	};
}
