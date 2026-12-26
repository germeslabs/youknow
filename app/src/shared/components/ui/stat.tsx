import type * as React from "react";

import { DisplayText } from "@/components/ui/display-text";
import { cn } from "@/lib/utils";

/** Two to four figures in a row. A figure that does not fit moves to the next line as a whole. */
function StatGroup({ className, ...props }: React.ComponentProps<"dl">) {
	return (
		<dl
			data-slot="stat-group"
			className={cn("flex min-w-0 flex-wrap gap-3 md:gap-4", className)}
			{...props}
		/>
	);
}

/** One figure with its name. Belongs into a `StatGroup`. */
function Stat({
	label,
	value,
	size,
	tone,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "children"> &
	Pick<React.ComponentProps<typeof DisplayText>, "size" | "tone"> & {
		label: React.ReactNode;
		value: React.ReactNode;
	}) {
	return (
		<div
			data-slot="stat"
			className={cn("grid flex-1 basis-[100px] content-start", className)}
			{...props}
		>
			<dt className="text-sm text-ink-soft">{label}</dt>
			<dd>
				<DisplayText size={size} tone={tone}>
					{value}
				</DisplayText>
			</dd>
		</div>
	);
}

export { Stat, StatGroup };
