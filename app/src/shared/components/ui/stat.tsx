import type * as React from "react";

import { DisplayText } from "@/components/ui/display-text";
import { cn } from "@/lib/utils";
import { MoneyAmount } from "./money-amount";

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
	description,
	unit,
	value,
	size,
	tone,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "children"> &
	Pick<React.ComponentProps<typeof DisplayText>, "size" | "tone"> & {
		label: React.ReactNode;
		description?: React.ReactNode;
		unit?: string;
		value: React.ReactNode;
	}) {
	return (
		<div
			data-slot="stat"
			className={cn(
				"flex-1 basis-[100px]",
				description != null ? "flex flex-col gap-1.5" : "grid content-start",
				className,
			)}
			{...props}
		>
			{description != null ? (
				<dt className="flex-1 text-[15px] leading-[1.35]">
					<span className="block font-semibold">{label}</span> {description}
				</dt>
			) : (
				<dt className="text-sm text-ink-soft">{label}</dt>
			)}
			<dd className={size === "amount" ? "leading-none" : undefined}>
				{unit ? (
					<MoneyAmount
						value={value}
						size={size ?? "default"}
						tone={tone}
						unit={unit}
					/>
				) : (
					<DisplayText size={size} tone={tone}>
						{value}
					</DisplayText>
				)}
			</dd>
		</div>
	);
}

export { Stat, StatGroup };
