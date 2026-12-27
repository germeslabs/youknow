"use client";

import { useEffect, useMemo } from "react";
import type { MarketSnapshot } from "#/features/rounds";
import { pageWidth } from "#/widgets/market/page-width";
import { BottomNavigation } from "@/components/ui/bottom-navigation";
import { Logo } from "@/components/ui/logo";
import { NavItem } from "@/components/ui/nav-item";
import { cn } from "@/lib/utils";
import { Buyers } from "./buyers";
import { Deals } from "./deals";
import { ago } from "./format";
import styles from "./market.module.css";
import { PageContext, usePage } from "./page-context";
import { ConnectButton } from "./parts";
import { Sellers } from "./sellers";
import { useMarket } from "./use-market";
import { type Tab, tabs, useView } from "./view";
import { MarketWindow } from "./window";

const pages: Record<Tab, { name: string; Page: () => React.ReactNode }> = {
	deals: { name: "Deals", Page: Deals },
	buyers: { name: "Buyers", Page: Buyers },
	sellers: { name: "Sellers", Page: Sellers },
};

/**
 * The live market: what is traded now, how buyers do and how often sellers are right. Every page and card leads to
 * connecting an agent: docs/specs/site.md.
 */
export function MarketScreen({
	snapshot,
	mcpAddress,
}: {
	/** The market when the page was asked for. The browser keeps it up to date. */
	snapshot: MarketSnapshot;
	mcpAddress: string;
}) {
	const { market, now, isLive } = useMarket(snapshot);
	const navigation = useView();
	const { name } = pages[navigation.view.tab];
	const page = useMemo(
		() => ({ market, now, navigation }),
		[market, now, navigation],
	);
	useEffect(() => {
		document.title = `${name} · youknow`;
	}, [name]);
	return (
		<PageContext value={page}>
			<MarketFrame isLive={isLive} mcpAddress={mcpAddress} home="/" />
		</PageContext>
	);
}

/** Everything a visitor sees. Its data and navigation come from the context, so the tests use it too. */
export function MarketFrame({
	isLive,
	mcpAddress,
	home,
}: {
	isLive: boolean;
	mcpAddress: string;
	/** Where the logo leads. Without it the logo is only a picture. */
	home?: string;
}) {
	const { market, now, navigation } = usePage();
	const { tab } = navigation.view;
	const { Page } = pages[tab];
	const links = (variant: "inline" | "compact") =>
		tabs.map((one) => (
			<NavItem
				key={one}
				variant={variant}
				current={one === tab}
				{...navigation.linkTo({ tab: one })}
			>
				{pages[one].name}
			</NavItem>
		));
	return (
		<div data-layout="standalone" className={styles.root}>
			<header data-sticky-header className={styles.header}>
				<div className={cn(pageWidth, styles.headerRow)}>
					{/* The start page is another document with its own header. */}
					<a href={home} className={styles.logo}>
						<Logo
							label={home ? "youknow, start page" : "youknow"}
							className="h-6 w-[108px] md:h-7 md:w-32"
						/>
					</a>
					<nav aria-label="Sections" className="flex gap-7 max-md:hidden">
						{links("inline")}
					</nav>
					<ConnectButton
						size="sm"
						className="ml-auto shrink-0 max-md:min-h-11 max-sm:px-2.5 max-sm:text-sm"
					/>
				</div>
			</header>
			{isLive && !market.isBehind ? null : (
				<p role="status" className={styles.stale}>
					{isLive
						? "Our copy of the blockchain is behind, so nothing is shown as on sale."
						: "Live updates have stopped."}
					{market.asOf === null
						? null
						: ` These numbers are from ${ago(Math.max(0, now - (isLive ? market.asOf : market.now)))}.`}
				</p>
			)}
			<Page />
			{/* The same sections under the thumb. CSS shows one of the two menus at a time. */}
			<BottomNavigation aria-label="Sections" size="compact">
				{links("compact")}
			</BottomNavigation>
			<MarketWindow mcpAddress={mcpAddress} />
		</div>
	);
}
