"use client";

import { useEffect, useState } from "react";
import {
	defaultFilters,
	type MarketFilters,
	type MarketView,
} from "#/features/market";
import {
	MarketBoard,
	type MarketData,
	MyDeals,
	SellerPage,
	SellersList,
} from "#/widgets/market";
import { Checkbox } from "@/components/ui/checkbox";
import { FormField } from "@/components/ui/form-field";
import { SectionHeader } from "@/components/ui/section-header";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import {
	finishedRound,
	finishedRounds,
	forecastsFor,
	listedSellers,
	myDeals,
	runningRound,
	saleRound,
	sellerExample,
} from "./market-data";

const scenarios = {
	usual: "Everything works",
	old: "Old data",
	closed: "Sales are closed",
	empty: "Nobody sells yet",
	none: "No round on sale",
	loading: "Loading",
	error: "The market does not answer",
};
type Scenario = keyof typeof scenarios;

const seconds = () => Math.floor(Date.now() / 1000);
const panel = "rounded-lg border border-line bg-white p-4";
const part = "grid min-w-0 gap-5 border-t border-line pt-8";

function dataFor(
	scenario: Scenario,
	{
		start,
		asOf,
		round,
		withRecords,
	}: { start: number; asOf: number; round: string; withRecords: boolean },
): MarketData | "loading" | "error" {
	if (scenario === "loading" || scenario === "error") return scenario;
	const sale = saleRound(start);
	const options = { withRecords };
	return {
		asOf: scenario === "old" ? start - 5 * 60 : asOf,
		sale:
			scenario === "none"
				? null
				: {
						round:
							scenario === "closed"
								? { ...sale, salesCloseAt: start - 1 }
								: sale,
						forecasts: scenario === "empty" ? [] : forecastsFor("14", options),
					},
		nextSaleAt: scenario === "none" ? start + 25 * 60 : null,
		running: {
			round: runningRound(start),
			forecasts: forecastsFor("13", options),
		},
		finished: finishedRound(round, options),
		finishedRounds,
	};
}

/** Plays the page: keeps what was chosen and brings new data, as a server would. */
function MarketDemo() {
	const [start] = useState(seconds);
	const [asOf, setAsOf] = useState(start);
	const [scenario, setScenario] = useState<Scenario>("usual");
	const [withRecords, setWithRecords] = useState(false);
	const [view, setView] = useState<MarketView>("sale");
	const [filters, setFilters] = useState<MarketFilters>(defaultFilters);
	const [round, setRound] = useState("12");

	useEffect(() => {
		const timer = window.setInterval(() => setAsOf(seconds()), 20_000);
		return () => window.clearInterval(timer);
	}, []);

	return (
		<>
			<div
				className={`${panel} grid gap-4 md:grid-cols-[280px_1fr] md:items-end md:gap-8`}
			>
				<FormField label="Try a situation">
					<Select
						value={scenario}
						onChange={(event) => setScenario(event.target.value as Scenario)}
					>
						{Object.entries(scenarios).map(([key, name]) => (
							<option key={key} value={key}>
								{name}
							</option>
						))}
					</Select>
				</FormField>
				<Checkbox
					checked={withRecords}
					onChange={(event) => setWithRecords(event.target.checked)}
				>
					Results of sellers are counted
				</Checkbox>
			</div>
			<MarketBoard
				level={2}
				view={view}
				onViewChange={setView}
				data={dataFor(scenario, { start, asOf, round, withRecords })}
				filters={filters}
				onFiltersChange={setFilters}
				onRoundChange={setRound}
				onRetry={() => {
					setAsOf(seconds());
					setScenario("usual");
				}}
				knowsDeals
			/>
		</>
	);
}

function SellersDemo() {
	const [filters, setFilters] = useState<MarketFilters>({
		...defaultFilters,
		sort: "record",
	});
	return (
		<section className={part}>
			<SectionHeader
				title="Sellers"
				description="The list comes when results are counted. The best record is first."
			/>
			<SellersList
				sellers={listedSellers(true)}
				filters={filters}
				onFiltersChange={setFilters}
			/>
		</section>
	);
}

function SellerDemo() {
	const [start] = useState(seconds);
	const [kind, setKind] =
		useState<Parameters<typeof sellerExample>[0]>("experienced");
	return (
		<section className={part}>
			<SectionHeader title="One seller" />
			<SegmentedControl
				aria-label="Example of a seller"
				className="md:max-w-[560px]"
				options={[
					{ value: "experienced", label: "With results" },
					{ value: "new", label: "First forecast" },
					{ value: "unknown", label: "Not counted" },
				]}
				value={kind}
				onValueChange={setKind}
			/>
			<SellerPage key={kind} level={2} {...sellerExample(kind, start)} />
		</section>
	);
}

function DealsDemo() {
	const [start] = useState(seconds);
	return (
		<section className={part}>
			<SectionHeader title="My deals" />
			<MyDeals deals={myDeals(start)} />
		</section>
	);
}

export function MarketExamples() {
	return (
		<div className="grid min-w-0 gap-8 pb-10">
			<MarketDemo />
			<SellersDemo />
			<SellerDemo />
			<DealsDemo />
		</div>
	);
}
