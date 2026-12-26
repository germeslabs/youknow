import { BottomNavigation } from "@/components/ui/bottom-navigation";
import { Icon } from "@/components/ui/icon";
import { NavItem } from "@/components/ui/nav-item";

const sections = [
	["market", "Market"],
	["sellers", "Sellers"],
] as const;
export type AppSection = (typeof sections)[number][0];
export type NavigationProps = {
	current: AppSection | "home";
	hrefs: Record<AppSection, string>;
	onNavigate?: (section: AppSection) => void;
};

export function AppNavigation({
	current,
	hrefs,
	onNavigate,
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
		>
			{name}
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
