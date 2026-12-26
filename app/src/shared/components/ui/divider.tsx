import type * as React from "react";

import { cn } from "@/lib/utils";

/** A line between parts. `strong` opens a list or a new part of the page. */
function Divider({
	strong = false,
	className,
	...props
}: React.ComponentProps<"hr"> & { strong?: boolean }) {
	return (
		<hr
			data-slot="divider"
			className={cn(
				"m-0 w-full border-0 border-t",
				strong ? "border-t-[1.5px] border-ink" : "border-line",
				className,
			)}
			{...props}
		/>
	);
}

export { Divider };
