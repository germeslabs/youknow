import NextLink from "next/link";
import type * as React from "react";

import { cn } from "@/lib/utils";

function List({ className, ...props }: React.ComponentProps<"ul">) {
	return (
		<ul
			data-slot="list"
			className={cn("min-w-0 border-t-[1.5px] border-ink", className)}
			{...props}
		/>
	);
}

/** One row: a picture, a title with a second line, and a value with its own second line. */
function ListItem({
	title,
	description,
	leading,
	value,
	detail,
	href,
	className,
	...props
}: Omit<React.ComponentProps<"li">, "title" | "children" | "value"> & {
	title: React.ReactNode;
	description?: React.ReactNode;
	leading?: React.ReactNode;
	value?: React.ReactNode;
	detail?: React.ReactNode;
	/** Makes the whole row a link. */
	href?: string;
}) {
	const row = (
		<>
			{leading}
			<span className="grid min-w-0 flex-1 wrap-break-word">
				<span className="font-semibold">{title}</span>
				{description != null ? (
					<span className="text-sm text-ink-soft">{description}</span>
				) : null}
			</span>
			{value != null || detail != null ? (
				<span className="grid max-w-1/2 min-w-0 text-right wrap-break-word">
					<span className="text-[17px] font-semibold">{value}</span>
					{detail != null ? (
						<span className="text-sm text-ink-soft">{detail}</span>
					) : null}
				</span>
			) : null}
		</>
	);
	const rowClass = "flex min-h-[72px] w-full items-center gap-3.5 py-3";
	return (
		<li
			data-slot="list-item"
			className={cn("min-w-0 border-b border-line", className)}
			{...props}
		>
			{href ? (
				<NextLink
					href={href}
					className={cn(
						rowClass,
						"rounded-[6px] hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue",
					)}
				>
					{row}
				</NextLink>
			) : (
				<div className={rowClass}>{row}</div>
			)}
		</li>
	);
}

export { List, ListItem };
