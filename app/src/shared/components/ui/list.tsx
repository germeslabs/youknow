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

type DataListCell = { value: React.ReactNode; detail?: React.ReactNode };

/** The columns from 768 px on, by the number of cells. */
const dataListColumns = [
	"md:grid-cols-[44px_minmax(0,1.5fr)_minmax(0,0.9fr)_16px]",
	"md:grid-cols-[44px_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.9fr)_16px]",
	"md:grid-cols-[44px_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.9fr)_16px]",
] as const;

/**
 * A row with up to two more columns than `ListItem`, for a list that is compared line by line. The whole row is one
 * link. A phone has no room for the cells: say there what matters most with `compactDescription` and `compactDetail`.
 */
function DataListRow({
	leading,
	title,
	description,
	compactDescription,
	cells = [],
	value,
	detail,
	compactDetail,
	className,
	...props
}: Omit<React.ComponentProps<"a">, "title" | "children" | "href"> & {
	href: string;
	leading: React.ReactNode;
	title: React.ReactNode;
	description?: React.ReactNode;
	/** Replaces `description` on a phone. */
	compactDescription?: React.ReactNode;
	/** Null keeps the place of a missing cell, so that the columns of a list stay in line. */
	cells?:
		| readonly []
		| readonly [DataListCell | null]
		| readonly [DataListCell | null, DataListCell | null];
	value: React.ReactNode;
	detail?: React.ReactNode;
	/** Replaces `detail` on a phone. */
	compactDetail?: React.ReactNode;
}) {
	const [first, second] = cells;
	// The spaces keep the parts apart in the name of the link. The grid does not show them.
	return (
		<li data-slot="data-list-row" className="min-w-0 border-b border-line">
			{/* Not the link of Next.js: it would load the page of every row in advance. */}
			<a
				className={cn(
					"grid min-h-[74px] grid-cols-[40px_minmax(0,1fr)_fit-content(50%)] items-center gap-3 py-2.5 hover:bg-[linear-gradient(90deg,transparent,rgb(23_23_74/0.06)_8%_92%,transparent)] focus-visible:rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue md:min-h-[70px] md:gap-4",
					dataListColumns[cells.length],
					className,
				)}
				{...props}
			>
				{leading}{" "}
				<DataListText
					value={title}
					detail={description}
					compactDetail={compactDescription}
				/>{" "}
				{cells.length > 0 ? (
					<DataListText {...first} className="max-md:hidden" />
				) : null}{" "}
				{cells.length > 1 ? (
					<DataListText {...second} className="max-md:hidden" />
				) : null}{" "}
				<DataListText
					value={value}
					detail={detail}
					compactDetail={compactDetail}
					className="text-right"
				/>
				<span
					aria-hidden="true"
					className="text-[20px] text-ink-soft max-md:hidden"
				>
					›
				</span>
			</a>
		</li>
	);
}

function DataListText({
	value,
	detail,
	compactDetail,
	className,
}: Partial<DataListCell> & {
	compactDetail?: React.ReactNode;
	className?: string;
}) {
	const detailClass = "text-[14px] text-ink-soft";
	return (
		<span className={cn("grid min-w-0 grid-cols-1 wrap-break-word", className)}>
			<span className="font-semibold">{value}</span>{" "}
			{detail != null ? (
				<span
					className={cn(detailClass, compactDetail != null && "max-md:hidden")}
				>
					{detail}
				</span>
			) : null}
			{compactDetail != null ? (
				<span className={cn(detailClass, "md:hidden")}>{compactDetail}</span>
			) : null}
		</span>
	);
}

export { DataListRow, List, ListItem };
