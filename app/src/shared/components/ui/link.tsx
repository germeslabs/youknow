import { Slot } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

/** A link inside text. Pass `asChild` to wrap the router's link. */
function Link({
	asChild = false,
	className,
	...props
}: React.ComponentProps<"a"> & { asChild?: boolean }) {
	const Comp = asChild ? Slot.Root : "a";
	return (
		<Comp
			data-slot="link"
			className={cn(
				"rounded-[6px] underline underline-offset-3 wrap-break-word hover:text-brand-blue focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue",
				className,
			)}
			{...props}
		/>
	);
}

export { Link };
