"use client";

import { type RefObject, useRef } from "react";
import { Button } from "@/components/ui/button";
import { FilterChip } from "@/components/ui/chip";
import {
	activeFilters,
	clearFilters,
	type FilterKey,
	type FilterOptions,
	type MarketFilters,
	withoutFilter,
} from "../domain/filters";
import { GOOD_PERCENT } from "../domain/records";

function nameOf(key: FilterKey, filters: MarketFilters): string {
	switch (key) {
		case "query":
			return `“${filters.query.trim()}”`;
		case "maxPrice":
			return `Up to ${filters.maxPrice} USDC`;
		case "goodRecord":
			return `${GOOD_PERCENT}%+ right`;
		case "boughtBefore":
			return "Bought before";
	}
}

/** How many were found and why. A screen reader hears the new number after every change. */
export function ActiveFilters({
	filters,
	onFiltersChange,
	options,
	found,
	total,
	noun = "forecasts",
	countRef,
}: {
	filters: MarketFilters;
	onFiltersChange: (filters: MarketFilters) => void;
	options: FilterOptions;
	found: number;
	total: number;
	noun?: string;
	/** For a button elsewhere that clears the filters and disappears with them. */
	countRef?: RefObject<HTMLParagraphElement | null>;
}) {
	const own = useRef<HTMLParagraphElement>(null);
	const count = countRef ?? own;
	const active = activeFilters(filters, options);
	function change(next: MarketFilters) {
		onFiltersChange(next);
		// The pressed button goes away. Without this the keyboard would start again from the top of the page.
		count.current?.focus();
	}
	return (
		<div className="flex min-h-[30px] min-w-0 flex-wrap items-center gap-2">
			<p
				ref={count}
				role="status"
				tabIndex={-1}
				className="mr-1 rounded-[6px] text-sm text-ink-soft focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue"
			>
				{active.length > 0 ? `${found} of ${total}` : total} {noun}
			</p>
			{active.map((key) => (
				<FilterChip
					key={key}
					onRemove={() => change(withoutFilter(filters, key))}
				>
					{nameOf(key, filters)}
				</FilterChip>
			))}
			{active.length > 0 ? (
				<Button
					size="xs"
					variant="link"
					onClick={() => change(clearFilters(filters))}
				>
					Clear all
				</Button>
			) : null}
		</div>
	);
}
