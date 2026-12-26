import type * as React from "react";

import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/** Events in the order they happen, such as the life of a round. */
function Timeline({ className, ...props }: React.ComponentProps<"ol">) {
	return (
		<ol
			data-slot="timeline"
			className={cn("grid min-w-0 gap-3.5 [counter-reset:step]", className)}
			{...props}
		/>
	);
}

function TimelineItem({
	state = "upcoming",
	title,
	time,
	className,
	children,
	...props
}: Omit<React.ComponentProps<"li">, "title"> & {
	state?: "completed" | "current" | "upcoming";
	title: React.ReactNode;
	time?: React.ReactNode;
}) {
	return (
		<li
			data-slot="timeline-item"
			data-state={state}
			aria-current={state === "current" ? "step" : undefined}
			className={cn(
				"group/item grid min-w-0 grid-cols-[28px_minmax(0,1fr)] gap-3 [counter-increment:step]",
				className,
			)}
			{...props}
		>
			<span
				aria-hidden="true"
				className={cn(
					"grid size-7 place-content-center rounded-full border-[1.5px] border-ink text-sm font-semibold group-data-[state=current]/item:bg-ink group-data-[state=current]/item:text-white",
					state !== "completed" && "before:content-[counter(step)]",
				)}
			>
				{state === "completed" ? (
					<Icon name="check" strokeWidth="2.5" className="size-4" />
				) : null}
			</span>
			<div className="grid min-w-0 gap-0.5 pt-0.5">
				<div className="flex flex-wrap items-baseline justify-between gap-x-4">
					<span className="min-w-0 group-data-[state=current]/item:font-semibold">
						{title}
						{state === "completed" ? (
							<span className="sr-only">, done</span>
						) : null}
					</span>
					{time ? <span className="text-sm text-ink-soft">{time}</span> : null}
				</div>
				{children ? (
					<div className="text-sm text-ink-soft">{children}</div>
				) : null}
			</div>
		</li>
	);
}

export { Timeline, TimelineItem };
