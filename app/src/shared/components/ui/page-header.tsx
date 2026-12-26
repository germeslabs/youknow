import type * as React from "react";

import { Heading } from "@/components/ui/heading";
import { cn } from "@/lib/utils";

/** The top of a page: a way back, the title, a line of text and actions. A page has one with the default level. */
function PageHeader({
	title,
	level = 1,
	back,
	description,
	actions,
	className,
	...props
}: Omit<React.ComponentProps<"header">, "title" | "children"> & {
	title: React.ReactNode;
	level?: 1 | 2;
	back?: React.ReactNode;
	description?: React.ReactNode;
	actions?: React.ReactNode;
}) {
	return (
		<header
			data-slot="page-header"
			className={cn(
				"flex min-w-0 flex-col gap-x-8 gap-y-4 md:flex-row md:flex-wrap md:items-center md:justify-between",
				className,
			)}
			{...props}
		>
			<div className="grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-2 wrap-break-word *:max-w-full md:flex-1 md:basis-64">
				{back}
				<Heading level={level} size="lg">
					{title}
				</Heading>
				{description != null ? (
					<div className="text-ink-soft">{description}</div>
				) : null}
			</div>
			{actions != null ? (
				<div className="max-w-full min-w-0">{actions}</div>
			) : null}
		</header>
	);
}

export { PageHeader };
