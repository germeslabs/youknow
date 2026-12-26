import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * The menu at the bottom of a phone, hidden from 768 px. Put it last on the page: it also takes its own
 * height in the page, so the fixed bar never covers the end of the content. The bar is as high as its links plus the
 * line above them: 62 px for `stacked` links, 56 px for `compact` ones.
 */
function BottomNavigation({
	size = "default",
	className,
	...props
}: React.ComponentProps<"nav"> & {
	"aria-label": string;
	/** `compact` is for `compact` links, which have no icon. */
	size?: "default" | "compact";
}) {
	return (
		<div
			data-slot="bottom-navigation"
			data-size={size}
			className="h-[calc(var(--bar)+env(safe-area-inset-bottom))] [--bar:63px] data-[size=compact]:[--bar:57px] md:hidden"
		>
			<nav
				className={cn(
					"fixed inset-x-0 bottom-0 z-6 grid min-h-(--bar) auto-cols-fr grid-flow-col border-t border-line bg-white pb-[env(safe-area-inset-bottom)] text-ink",
					className,
				)}
				{...props}
			/>
		</div>
	);
}

export { BottomNavigation };
