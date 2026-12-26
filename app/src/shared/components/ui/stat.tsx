import type * as React from "react";

import { DisplayText } from "@/components/ui/display-text";
import { cn } from "@/lib/utils";
import { MoneyAmount } from "./money-amount";

const layouts = {
	default: "flex flex-wrap gap-3 md:gap-4",
	/** Each figure is as wide as its text. For `compact` figures. */
	row: "flex flex-wrap justify-between gap-3 md:justify-start md:gap-x-14 md:gap-y-4",
	/** The same, but two and two on a phone. */
	pairs:
		"grid grid-cols-2 gap-3 md:flex md:flex-wrap md:justify-start md:gap-x-14 md:gap-y-4",
};

/** Two to four figures in a row. A figure that does not fit moves to the next line as a whole. */
function StatGroup({
	layout = "default",
	className,
	...props
}: React.ComponentProps<"dl"> & { layout?: keyof typeof layouts }) {
	return (
		<dl
			data-slot="stat-group"
			className={cn("min-w-0", layouts[layout], className)}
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
	Pick<React.ComponentProps<typeof DisplayText>, "tone"> & {
		/** `compact` is a figure in the text face, for the facts under a bigger number. */
		size?: React.ComponentProps<typeof DisplayText>["size"] | "compact";
		label: React.ReactNode;
		description?: React.ReactNode;
		unit?: string;
		value: React.ReactNode;
	}) {
	if (size === "compact")
		return (
			<div
				data-slot="stat"
				className={cn("min-w-0 max-w-full wrap-break-word", className)}
				{...props}
			>
				<dt className="text-[13px] text-ink-soft md:text-sm">
					{label}
					{description != null ? <> {description}</> : null}
				</dt>
				<dd
					className={cn(
						"text-base font-semibold md:text-lg",
						tone === "good" && "text-good",
						tone === "bad" && "text-bad",
					)}
				>
					{value}
					{unit ? ` ${unit}` : null}
				</dd>
			</div>
		);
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
