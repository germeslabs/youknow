import type * as React from "react";

import { Heading } from "@/components/ui/heading";
import { cn } from "@/lib/utils";

/** The title of a part of a page, with an optional note or action on the right. */
function SectionHeader({
	title,
	layout = "stacked",
	level = 2,
	description,
	action,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "title" | "children"> & {
	title: React.ReactNode;
	layout?: "stacked" | "split";
	level?: 2 | 3 | 4;
	description?: React.ReactNode;
	action?: React.ReactNode;
}) {
	return (
		<div
			data-slot="section-header"
			className={cn(
				"grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 wrap-break-word",
				layout === "split" &&
					description != null &&
					"gap-3 md:grid-cols-[7fr_5fr] md:items-end md:gap-10",
				className,
			)}
			{...props}
		>
			<div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<Heading level={level} size={layout === "split" ? "section" : "md"}>
					{title}
				</Heading>
				{action != null ? (
					<div className="min-w-0 text-sm text-ink-soft">{action}</div>
				) : null}
			</div>
			{description != null ? (
				<div
					className={cn(
						"text-ink-soft",
						layout === "split" && "max-w-[52ch] md:text-[17px]",
					)}
				>
					{description}
				</div>
			) : null}
		</div>
	);
}

export { SectionHeader };
