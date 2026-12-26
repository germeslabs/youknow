"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CounterBadge } from "@/components/ui/counter-badge";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { Popover } from "@/components/ui/popover";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
	activeFilters,
	type FilterOptions,
	type MarketFilters,
	type MarketSort,
	sortOf,
} from "../domain/filters";
import { ENOUGH_ROUNDS, GOOD_PERCENT } from "../domain/records";

const sortNames: Record<MarketSort, string> = {
	record: "Best",
	price: "Cheapest",
	copies: "Selling out",
};
const prices = [null, 1, 2, 5];

/** Every choice works at once. The button only closes the panel and says how much is left. */
export function FilterPanel({
	filters,
	onFiltersChange,
	options,
	found,
	total,
}: {
	filters: MarketFilters;
	onFiltersChange: (filters: MarketFilters) => void;
	options: FilterOptions;
	found: number;
	total: number;
}) {
	const [open, setOpen] = useState(false);
	const active = activeFilters(filters, options).filter(
		(key) => key !== "query",
	).length;
	const sort = sortOf(filters, options);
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
			{sort && options.sorts.length > 1 ? (
				<FormField label="Show first">
					<SegmentedControl
						options={options.sorts.map((value) => ({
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
					value={String(filters.maxPrice ?? "any")}
					onValueChange={(value) =>
						onFiltersChange({
							...filters,
							maxPrice: value === "any" ? null : Number(value),
						})
					}
				/>
			</FormField>
			{options.records || options.boughtBefore ? (
				<div>
					{options.records ? (
						<Checkbox
							checked={filters.goodRecord}
							onChange={(event) =>
								onFiltersChange({
									...filters,
									goodRecord: event.target.checked,
								})
							}
							hint={`After ${ENOUGH_ROUNDS} rounds or more`}
						>
							{GOOD_PERCENT}%+ right
						</Checkbox>
					) : null}
					{options.boughtBefore ? (
						<Checkbox
							checked={filters.boughtBefore}
							onChange={(event) =>
								onFiltersChange({
									...filters,
									boughtBefore: event.target.checked,
								})
							}
							hint="Sellers from my deals"
						>
							Bought before
						</Checkbox>
					) : null}
				</div>
			) : null}
			<Button onClick={() => setOpen(false)}>
				Show {found} of {total}
			</Button>
		</Popover>
	);
}
