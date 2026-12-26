"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	ActiveFilters,
	applyFilters,
	clearFilters,
	type Filterable,
	type FilterOptions,
	FilterPanel,
	LoadMoreButton,
	type MarketFilters,
	SearchToolbar,
} from "#/features/market";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/state";
import { cn } from "@/lib/utils";

const FIRST_ROWS = 8;
const MORE_ROWS = 16;

export type FilterState = {
	filters: MarketFilters;
	onFiltersChange: (filters: MarketFilters) => void;
};

/** Rows with search, filters, order and "Show more". One for forecasts, results and sellers. */
export function MarketList<Item extends Filterable & { id: string }>({
	items,
	filters,
	onFiltersChange,
	options,
	noun,
	label,
	lead,
	empty,
	renderRow,
	footer,
}: FilterState & {
	items: readonly Item[];
	options: FilterOptions;
	/** What is counted, in plural. */
	noun: string;
	/** The name of the list for screen readers. */
	label: string;
	lead?: ReactNode;
	/** Shown instead of the search when there is nothing to search in. */
	empty: ReactNode;
	renderRow: (item: Item) => ReactNode;
	footer?: ReactNode;
}) {
	const list = useRef<HTMLUListElement>(null);
	const count = useRef<HTMLParagraphElement>(null);
	const firstNew = useRef<number>(null);
	// Another search is another list and starts from its first rows.
	const search = JSON.stringify(filters);
	const [more, setMore] = useState({ search, limit: FIRST_ROWS });
	const limit = more.search === search ? more.limit : FIRST_ROWS;

	const found = applyFilters(items, filters, options);
	const rows = found.slice(0, limit);
	const rest = found.length - rows.length;

	useEffect(() => {
		if (firstNew.current === null || rows.length <= firstNew.current) return;
		// The button moves down or goes away. The keyboard goes on from the first new row.
		list.current?.children[firstNew.current]?.querySelector("a")?.focus();
		firstNew.current = null;
	}, [rows.length]);

	if (items.length === 0)
		return (
			<div className="grid min-w-0 gap-4">
				{lead}
				{empty}
			</div>
		);
	const shared = {
		filters,
		onFiltersChange,
		options,
		found: found.length,
		total: items.length,
	};
	return (
		<div className="grid min-w-0 gap-4">
			<div
				className={cn(
					"grid min-w-0 gap-4",
					!lead &&
						"md:flex md:flex-row-reverse md:items-center md:justify-between",
				)}
			>
				<SearchToolbar
					query={filters.query}
					onQueryChange={(query) => onFiltersChange({ ...filters, query })}
					lead={lead}
					filters={<FilterPanel {...shared} />}
				/>
				<ActiveFilters {...shared} noun={noun} countRef={count} />
			</div>
			{rows.length > 0 ? (
				<ul
					ref={list}
					aria-label={label}
					className="min-w-0 border-t-[1.5px] border-ink"
				>
					{rows.map(renderRow)}
				</ul>
			) : (
				<EmptyState
					title="Nothing found"
					level={3}
					action={
						<Button
							size="sm"
							variant="secondary"
							onClick={() => {
								onFiltersChange(clearFilters(filters));
								count.current?.focus();
							}}
						>
							Clear search and filters
						</Button>
					}
				>
					No {noun} fit what you chose. There are {items.length} in total.
				</EmptyState>
			)}
			{rest > 0 ? (
				<LoadMoreButton
					next={Math.min(rest, MORE_ROWS)}
					onLoadMore={() => {
						firstNew.current = rows.length;
						setMore({ search, limit: limit + MORE_ROWS });
					}}
				/>
			) : null}
			{rows.length > 0 ? footer : null}
		</div>
	);
}
