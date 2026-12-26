import type * as React from "react";

import { cn } from "@/lib/utils";

/** The browser's range control. Set `aria-valuetext` when the number alone says too little. */
function Slider({
	className,
	...props
}: Omit<React.ComponentProps<"input">, "type">) {
	return (
		<input
			data-slot="slider"
			{...props}
			type="range"
			className={cn(
				"m-0 h-8 w-full min-w-0 cursor-pointer accent-ink focus-visible:rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue disabled:cursor-not-allowed disabled:opacity-45",
				className,
			)}
		/>
	);
}

export { Slider };
