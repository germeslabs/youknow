import type * as React from "react";

import { cn } from "@/lib/utils";

/** Fills differ by pattern as well as colour. */
const fills = {
	solid: "bg-brand-blue",
	striped:
		"border border-brand-red bg-[repeating-linear-gradient(90deg,var(--color-brand-red)_0_1.5px,transparent_1.5px_4px)]",
	good: "bg-good",
	muted: "bg-[#8a93b5]",
};

type ChartFill = keyof typeof fills;

type ChartSegment = {
	label: string;
	value: number;
	/** The value as text, already rounded and with its unit. */
	valueText: string;
	fill: ChartFill;
};

/** Parts of one amount. Bars with the same `max` can be compared. A screen reader hears the label and each part. */
function StackedBar({
	label,
	segments,
	max,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "children"> & {
	label: string;
	segments: readonly ChartSegment[];
	max: number;
}) {
	const shown = segments.filter((segment) => segment.value > 0);
	const parts = shown.map((part) => `${part.label} ${part.valueText}`);
	return (
		<div
			data-slot="stacked-bar"
			role="img"
			aria-label={`${label}: ${parts.join(", ") || "nothing"}`}
			className={cn("flex h-3.5 min-w-0 gap-0.5", className)}
			{...props}
		>
			{shown.map((segment) => (
				<span
					key={segment.label}
					className={cn("min-w-0.5 rounded-[2px]", fills[segment.fill])}
					style={{ width: `${(segment.value / max) * 100}%` }}
				/>
			))}
		</div>
	);
}

function ChartLegend({
	items,
	className,
	...props
}: Omit<React.ComponentProps<"ul">, "children"> & {
	items: readonly { label: string; fill: ChartFill }[];
}) {
	return (
		<ul
			data-slot="chart-legend"
			className={cn(
				"flex min-w-0 flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft",
				className,
			)}
			{...props}
		>
			{items.map(({ label, fill }) => (
				<li key={label} className="flex min-w-0 items-center gap-2">
					<span
						aria-hidden="true"
						className={cn("size-3.5 shrink-0 rounded-[2px]", fills[fill])}
					/>
					{label}
				</li>
			))}
		</ul>
	);
}

export { ChartLegend, type ChartSegment, StackedBar };
