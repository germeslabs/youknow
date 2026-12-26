import type { MouseEvent } from "react";
import { BottomNavigation } from "@/components/ui/bottom-navigation";
import { Icon } from "@/components/ui/icon";
import { NavItem } from "@/components/ui/nav-item";

const sections = [
	["market", "Market"],
	["sellers", "Sellers"],
	["forecast", "Sell a forecast"],
	["agent", "Agent"],
	["deals", "My deals"],
] as const;
export type AppSection = (typeof sections)[number][0];
export type NavigationProps = {
	current: AppSection | "home";
	/** A section without an address stays out of the menu. */
	hrefs: Partial<Record<AppSection, string>>;
	onNavigate?: (section: AppSection) => void;
	activeDeals?: number;
};

/** Follows a link inside the page. A click that asks for a new tab or window stays with the browser. */
export function openInPage(open: () => void) {
	return (event: MouseEvent) => {
		if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
			return;
		event.preventDefault();
		open();
	};
}

export function AppNavigation({
	current,
	hrefs,
	onNavigate,
	activeDeals = 0,
	mobile = false,
}: NavigationProps & { mobile?: boolean }) {
	if (mobile && current === "home") return null;
	const shown = sections.filter(([id]) => hrefs[id] !== undefined);
	const items = shown.map(([id, name]) => (
		<NavItem
			key={id}
			variant={mobile ? "stacked" : "inline"}
			current={current === id}
			href={hrefs[id]}
			onClick={onNavigate ? openInPage(() => onNavigate(id)) : undefined}
			icon={mobile ? <Icon name={id} /> : undefined}
			badge={
				id === "deals" && activeDeals > 0 ? (
					<span className="block min-w-[17px] rounded-full bg-ink px-1 text-center text-xs leading-[17px] font-semibold text-white md:min-w-5 md:leading-5">
						{/* More digits would not fit next to the icon on a phone. */}
						<span aria-hidden="true">
							{activeDeals > 99 ? "99+" : activeDeals}
						</span>
						<span className="sr-only">
							{activeDeals} active {activeDeals === 1 ? "deal" : "deals"}
						</span>
					</span>
				) : undefined
			}
		>
			{mobile && id === "forecast" ? "Sell" : name}
		</NavItem>
	));
	return mobile ? (
		<BottomNavigation aria-label="Main">{items}</BottomNavigation>
	) : (
		<nav aria-label="Main" className="hidden gap-3 md:flex lg:gap-[26px]">
			{items}
		</nav>
	);
}
