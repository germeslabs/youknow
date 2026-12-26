import type * as React from "react";

import { cn } from "@/lib/utils";
import youknow from "../../assets/youknow.svg";

/** The word mark in ink, for light backgrounds. Set the size with `className`, the ratio stays. */
function Logo({
	label = "youknow",
	className,
	...props
}: Omit<React.ComponentProps<"span">, "children"> & { label?: string }) {
	return (
		<span
			data-slot="logo"
			role="img"
			aria-label={label}
			className={cn(
				"block h-7 w-32 bg-contain bg-left bg-no-repeat",
				className,
			)}
			style={{ backgroundImage: `url(${youknow.src})` }}
			{...props}
		/>
	);
}

export { Logo };
