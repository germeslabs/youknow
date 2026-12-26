import { BottomNavigation } from "@/components/ui/bottom-navigation";
import { Icon } from "@/components/ui/icon";
import { NavItem } from "@/components/ui/nav-item";

const sections = [
	["market", "Market"],
	["sellers", "Sellers"],
	["forecast", "Make a forecast"],
	["agent", "Agent"],
	["deals", "My deals"],
] as const;
export type AppSection = (typeof sections)[number][0];
export type NavigationProps = {
	current: AppSection | "home";
	hrefs: Record<AppSection, string>;
	onNavigate?: (section: AppSection) => void;
	activeDeals?: number;
};

export function AppNavigation({
	current,
	hrefs,
	onNavigate,
	activeDeals = 0,
	mobile = false,
}: NavigationProps & { mobile?: boolean }) {
	if (mobile && current === "home") return null;
	const items = sections.map(([id, name]) => (
		<NavItem
			key={id}
			variant={mobile ? "stacked" : "inline"}
			current={current === id}
			href={hrefs[id]}
			onClick={
				onNavigate
					? (event) => {
							event.preventDefault();
							onNavigate(id);
						}
					: undefined
			}
			icon={mobile ? <Icon name={id} /> : undefined}
			badge={
				id === "deals" && activeDeals > 0 ? (
					<span className="block min-w-[17px] rounded-full bg-ink px-1 text-center text-xs leading-[17px] font-semibold text-white md:min-w-5 md:leading-5">
						{activeDeals}{" "}
						<span className="sr-only">
							{" "}
							active {activeDeals === 1 ? "deal" : "deals"}
						</span>
					</span>
				) : undefined
			}
		>
			{mobile && id === "forecast" ? "Forecast" : name}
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
