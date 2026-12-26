import type * as React from "react";

import { cn } from "@/lib/utils";

type SortDirection = "ascending" | "descending";

/** A column header that asks for another order. Leave `direction` out while another column decides the order. */
function SortableHeader({
	direction,
	onSort,
	firstDirection = "descending",
	align = "left",
	className,
	children,
	...props
}: Omit<React.ComponentProps<"th">, "align" | "scope"> & {
	direction?: SortDirection;
	onSort: (direction: SortDirection) => void;
	/** The order of the first press. */
	firstDirection?: SortDirection;
	align?: "left" | "right";
}) {
	const opposite = direction === "ascending" ? "descending" : "ascending";
	// Inside the edge of the column, so that a right-aligned title stays above its numbers.
	const arrow = direction ? (
		<span aria-hidden="true">{direction === "ascending" ? "↑" : "↓"}</span>
	) : null;
	return (
		<th
			data-slot="sortable-header"
			{...props}
			scope="col"
			aria-sort={direction}
			className={cn("font-normal", className)}
		>
			<button
				type="button"
				onClick={() => onSort(direction ? opposite : firstDirection)}
				className={cn(
					"inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-[6px] hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue",
					align === "right" && "justify-end text-right",
					direction && "font-semibold text-ink",
				)}
			>
				{align === "right" ? arrow : null}
				{children}
				{align === "left" ? arrow : null}
			</button>
		</th>
	);
}

export { SortableHeader, type SortDirection };
