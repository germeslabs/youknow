"use client";

import { useEffect, useMemo, useState } from "react";
import type { MarketSnapshot } from "#/features/rounds";
import { BottomNavigation } from "@/components/ui/bottom-navigation";
import { Logo } from "@/components/ui/logo";
import { NavItem } from "@/components/ui/nav-item";
import { cn } from "@/lib/utils";
import { Buyers } from "./buyers";
import { Deals } from "./deals";
import { ago } from "./format";
import styles from "./market.module.css";
import { PageContext } from "./page-context";
import { ConnectButton } from "./parts";
import { Sellers } from "./sellers";
import { useMarket } from "./use-market";
import { type Tab, tabs, useView } from "./view";
import { CardWindow } from "./window";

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
	const { tab } = navigation.view;
	const { Page, name } = pages[tab];
	const page = useMemo(
		() => ({ market, now, navigation }),
		[market, now, navigation],
	);
	useEffect(() => {
		document.title = `${name} · youknow`;
	}, [name]);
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
		<PageContext value={page}>
			<div data-layout="standalone" className={styles.root}>
				<header data-sticky-header className={styles.header}>
					<div className={cn(styles.width, styles.headerRow)}>
						{/* The start page is another document with its own header. */}
						<a href="/" className={styles.logo}>
							<Logo
								label="youknow, start page"
								className="h-6 w-[108px] md:h-7 md:w-32"
							/>
						</a>
						<nav aria-label="Sections" className="flex gap-7 max-md:hidden">
							{links("inline")}
						</nav>
						<HeaderAction key={tab} />
					</div>
				</header>
				{isLive ? null : (
					<p role="status" className={styles.stale}>
						Live updates have stopped. These numbers are from{" "}
						{ago(now - market.now)}.
					</p>
				)}
				<Page />
				{/* The same sections under the thumb. CSS shows one of the two menus at a time. */}
				<BottomNavigation aria-label="Sections" size="compact">
					{links("compact")}
				</BottomNavigation>
				<CardWindow mcpAddress={mcpAddress} />
			</div>
		</PageContext>
	);
}

/** One main button at a time: this one waits until the buttons of the page are out of sight. */
function HeaderAction() {
	const [inSight, setInSight] = useState(true);
	useEffect(() => {
		if (typeof IntersectionObserver === "undefined") return;
		const seen = new Set<Element>();
		const observer = new IntersectionObserver(
			(entries) => {
				for (const { target, isIntersecting } of entries) {
					if (isIntersecting) seen.add(target);
					else seen.delete(target);
				}
				setInSight(seen.size > 0);
			},
			// A button under the header is out of sight.
			{ rootMargin: "-72px 0px 0px" },
		);
		for (const node of document.querySelectorAll("[data-main-action]"))
			observer.observe(node);
		return () => observer.disconnect();
	}, []);
	return (
		<ConnectButton
			size="sm"
			isMain={false}
			className={cn(
				"ml-auto transition-[opacity,visibility]",
				inSight && "invisible opacity-0",
			)}
		/>
	);
}
