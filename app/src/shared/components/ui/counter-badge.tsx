import type * as React from "react";

import { cn } from "@/lib/utils";

/** A count next to a name. `label` says what is counted, for screen readers: "2 active deals". */
function CounterBadge({
	count,
	label,
	max = 99,
	className,
	...props
}: Omit<React.ComponentProps<"span">, "children"> & {
	count: number;
	label: string;
	max?: number;
}) {
	return (
		<span
			data-slot="counter-badge"
			className={cn(
				"inline-block min-w-5 rounded-[10px] bg-ink px-1.5 text-center text-xs leading-5 font-semibold text-white",
				className,
			)}
			{...props}
		>
			<span aria-hidden="true">{count > max ? `${max}+` : count}</span>
			<span className="sr-only">{label}</span>
		</span>
	);
}

export { CounterBadge };
