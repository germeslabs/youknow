import type * as React from "react";

import { cn } from "@/lib/utils";

const sizes = { sm: "size-9", default: "size-11", lg: "size-[72px]" };

/** A round picture or drawing. Without `label` it is decorative, because a name usually stands next to it. */
function Avatar({
	size = "default",
	label,
	className,
	...props
}: React.ComponentProps<"span"> & {
	size?: keyof typeof sizes;
	label?: string;
}) {
	return (
		<span
			data-slot="avatar"
			{...(label
				? { role: "img", "aria-label": label }
				: { "aria-hidden": true })}
			className={cn(
				"grid shrink-0 place-content-center overflow-hidden rounded-full bg-lilac font-semibold text-ink *:max-h-full *:max-w-full",
				sizes[size],
				className,
			)}
			{...props}
		/>
	);
}

export { Avatar };
