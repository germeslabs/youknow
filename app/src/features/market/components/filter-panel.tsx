"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CounterBadge } from "@/components/ui/counter-badge";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { Popover } from "@/components/ui/popover";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
	activeFilters,
	type MarketFilters,
	type MarketSort,
	priceLimit,
	sortOf,
} from "../domain/filters";

const sortNames: Record<MarketSort, string> = {
	price: "Cheapest",
	copies: "Selling out",
};
const prices = [null, 1, 2, 5];

/** Every choice works at once. The button only closes the panel and says how much is left. */
export function FilterPanel({
	filters,
	onFiltersChange,
	sorts,
	found,
	total,
}: {
	filters: MarketFilters;
	onFiltersChange: (filters: MarketFilters) => void;
	/** The orders that the data allows. */
	sorts: readonly MarketSort[];
	found: number;
	total: number;
}) {
	const [open, setOpen] = useState(false);
	const active = activeFilters(filters).filter((key) => key !== "query").length;
	const sort = sortOf(filters, sorts);
	return (
		<Popover
			title="Filters"
			open={open}
			onOpenChange={setOpen}
			trigger={
				<Button size="sm" variant="secondary" className="shrink-0">
					<Icon name="filters" />
					Filters
					{active > 0 ? (
						<CounterBadge count={active} label={`, ${active} in use`} />
					) : null}
				</Button>
			}
		>
			{sorts.length > 1 ? (
				<FormField label="Show first">
					<SegmentedControl
						options={sorts.map((value) => ({
							value,
							label: sortNames[value],
						}))}
						value={sort}
						onValueChange={(value) =>
							onFiltersChange({ ...filters, sort: value })
						}
					/>
				</FormField>
			) : null}
			<FormField label="Price, USDC">
				<SegmentedControl
					options={prices.map((price) => ({
						value: String(price ?? "any"),
						label: price === null ? "Any" : `Up to ${price}`,
					}))}
					value={String(priceLimit(filters) ?? "any")}
					onValueChange={(value) =>
						onFiltersChange({
							...filters,
							maxPrice: value === "any" ? null : Number(value),
						})
					}
				/>
			</FormField>
			<Button onClick={() => setOpen(false)}>
				Show {found} of {total}
			</Button>
		</Popover>
	);
}
