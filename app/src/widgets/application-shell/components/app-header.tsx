import type { ReactNode } from "react";
import { Logo } from "@/components/ui/logo";
import { cn } from "@/lib/utils";
import { AppNavigation, type NavigationProps } from "./app-navigation";

export function AppHeader({
	action,
	homeHref,
	onHome,
	className,
	...navigation
}: NavigationProps & {
	/** The main action of the site: a button that opens "Connect an agent". */
	action: ReactNode;
	homeHref: string;
	className?: string;
	onHome?: () => void;
}) {
	return (
		<header
			className={cn(
				"sticky top-0 z-5 border-b text-ink",
				navigation.current === "home"
					? "border-transparent bg-[#9cd9c3]"
					: "border-line bg-ground",
				className,
			)}
		>
			<div className="mx-auto flex h-[60px] w-[calc(100%-40px)] max-w-[1200px] items-center gap-3 md:h-[72px] md:w-[calc(100%-80px)] md:gap-5 lg:gap-8">
				<a
					href={homeHref}
					onClick={
						onHome
							? (event) => {
									event.preventDefault();
									onHome();
								}
							: undefined
					}
					className="shrink-0 py-2 focus-visible:outline-brand-blue"
				>
					<Logo
						label="youknow, home"
						className="h-[25px] w-28 lg:h-7 lg:w-32"
					/>
				</a>
				<AppNavigation {...navigation} />
				<div className="ml-auto min-w-0">{action}</div>
			</div>
		</header>
	);
}
