"use client";

import type * as React from "react";

import { cn } from "@/lib/utils";

/** The tallest bar and the tick that stands for zero, in pixels. */
const [TALLEST, TICK] = [170, 4];

type ChartColumn = {
	id: string;
	/** The height of the bar. Anything below zero is drawn like zero. */
	value: number;
	/** The value as text, already rounded. */
	valueText: string;
	/** A short text under the bar, such as a time. */
	label: string;
	/** What a screen reader says: the label and the value in a full sentence. */
	name: string;
	/** For a column that only some screens have room for. */
	className?: string;
};

/** Columns on one baseline, one of them chosen. The caller shows the details of the chosen one next to the chart. */
function ColumnChart({
	label,
	items,
	value,
	onValueChange,
	className,
	...props
}: Omit<React.ComponentProps<"fieldset">, "children" | "onChange"> & {
	/** What the columns show together. */
	label: string;
	items: readonly ChartColumn[];
	/** The id of the chosen column. */
	value: string;
	onValueChange: (id: string) => void;
}) {
	if (items.length === 0) return null;
	const highest = Math.max(...items.map((item) => item.value));
	return (
		<fieldset
			data-slot="column-chart"
			aria-label={label}
			className={cn(
				"mb-[30px] grid min-w-0 auto-cols-[minmax(0,1fr)] grid-flow-col items-end gap-2 border-ink border-b-[1.5px] md:gap-3.5",
				className,
			)}
			{...props}
		>
			{items.map((item, i) => (
				<button
					key={item.id}
					type="button"
					aria-pressed={item.id === value}
					aria-label={item.name}
					onClick={() => onValueChange(item.id)}
					className={cn(
						"group relative flex h-[220px] min-w-0 cursor-pointer flex-col justify-end rounded-[6px] text-center text-ink-soft focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue aria-pressed:text-ink",
						item.className,
					)}
				>
					<span className="mb-1.5 whitespace-nowrap text-[13px] font-medium group-hover:underline group-hover:underline-offset-3 group-aria-pressed:font-semibold md:text-[15px]">
						{item.valueText}
					</span>
					<span
						aria-hidden="true"
						data-slot="column-chart-bar"
						className="bg-[linear-gradient(90deg,var(--color-brand-blue),#c8607a)] [--shade:.5] [mask:linear-gradient(black,black)_top/100%_2.25px_no-repeat,repeating-linear-gradient(135deg,rgb(0_0_0/var(--shade))_0_1px,transparent_1px_5.6px)] group-aria-pressed:[--shade:1]"
						style={{
							height:
								highest > 0
									? Math.max(TICK, (item.value / highest) * TALLEST)
									: TICK,
							// Together the bars make one gradient from the first to the last.
							backgroundSize: `${items.length * 100}% 100%`,
							backgroundPositionX: `${(i / Math.max(1, items.length - 1)) * 100}%`,
						}}
					/>
					<span className="absolute inset-x-0 top-[calc(100%+7px)] whitespace-nowrap text-sm group-hover:underline group-hover:underline-offset-3 group-aria-pressed:font-semibold">
						{item.label}
					</span>
				</button>
			))}
		</fieldset>
	);
}

export { type ChartColumn, ColumnChart };
