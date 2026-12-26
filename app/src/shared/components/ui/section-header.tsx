import type * as React from "react";

import { Heading } from "@/components/ui/heading";
import { cn } from "@/lib/utils";

/** The title of a part of a page, with an optional note or action on the right. */
function SectionHeader({
	title,
	level = 2,
	description,
	action,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "title" | "children"> & {
	title: React.ReactNode;
	level?: 2 | 3 | 4;
	description?: React.ReactNode;
	action?: React.ReactNode;
}) {
	return (
		<div
			data-slot="section-header"
			className={cn(
				"grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 wrap-break-word",
				className,
			)}
			{...props}
		>
			<div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<Heading level={level}>{title}</Heading>
				{action != null ? (
					<div className="min-w-0 text-sm text-ink-soft">{action}</div>
				) : null}
			</div>
			{description != null ? (
				<div className="text-ink-soft">{description}</div>
			) : null}
		</div>
	);
}

export { SectionHeader };
