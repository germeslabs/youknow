import type * as React from "react";

import { cn } from "@/lib/utils";
import know from "../../assets/know.svg";

/** The word mark in ink, for light backgrounds. Set the size with `className`, the ratio stays. */
function Logo({
	label = "Know",
	className,
	...props
}: Omit<React.ComponentProps<"span">, "children"> & { label?: string }) {
	return (
		<span
			data-slot="logo"
			role="img"
			aria-label={label}
			className={cn(
				"block h-7 w-[93px] bg-contain bg-left bg-no-repeat",
				className,
			)}
			style={{ backgroundImage: `url(${know.src})` }}
			{...props}
		/>
	);
}

export { Logo };
