import type * as React from "react";

import { cn } from "@/lib/utils";

/** Turns while something is on its way. Decorative: the text next to it says what is happening. */
function Spinner({
	className,
	...props
}: Omit<React.ComponentProps<"span">, "children">) {
	return (
		<span
			data-slot="spinner"
			aria-hidden="true"
			className={cn(
				"block size-5 shrink-0 animate-spin rounded-full border-3 border-line border-t-ink motion-reduce:[animation-duration:4s]",
				className,
			)}
			{...props}
		/>
	);
}

export { Spinner };
