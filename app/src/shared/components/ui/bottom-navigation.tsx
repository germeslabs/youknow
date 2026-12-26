import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * The menu at the bottom of a phone, hidden from 768 px. Put it last on the page: it also takes its own
 * height in the page, so the fixed bar never covers the end of the content.
 */
function BottomNavigation({
	className,
	...props
}: React.ComponentProps<"nav"> & { "aria-label": string }) {
	return (
		<div
			data-slot="bottom-navigation"
			className="h-[calc(63px+env(safe-area-inset-bottom))] md:hidden"
		>
			<nav
				className={cn(
					"fixed inset-x-0 bottom-0 z-6 grid auto-cols-fr grid-flow-col border-t border-line bg-white pb-[env(safe-area-inset-bottom)] text-ink",
					className,
				)}
				{...props}
			/>
		</div>
	);
}

export { BottomNavigation };
