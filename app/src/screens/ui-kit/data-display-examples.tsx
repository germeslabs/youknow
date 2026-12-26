"use client";

import { useState } from "react";
import { Accordion, AccordionItem } from "@/components/ui/accordion";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip, FilterChip } from "@/components/ui/chip";
import { CodeBlock } from "@/components/ui/code-block";
import { ColumnChart } from "@/components/ui/column-chart";
import { Countdown } from "@/components/ui/countdown";
import { CounterBadge } from "@/components/ui/counter-badge";
import {
	DataTable,
	type DataTableColumn,
	type DataTableSort,
} from "@/components/ui/data-table";
import { DisplayText } from "@/components/ui/display-text";
import { Icon } from "@/components/ui/icon";
import { KeyValueList } from "@/components/ui/key-value-list";
import { type DrawChart, LineChart } from "@/components/ui/line-chart";
import { DataListRow, List, ListItem } from "@/components/ui/list";
import { Logo } from "@/components/ui/logo";
import { ProgressBar } from "@/components/ui/progress-bar";
import { ChartLegend, StackedBar } from "@/components/ui/stacked-bar";
import { Stat, StatGroup } from "@/components/ui/stat";
import { Text } from "@/components/ui/text";
import { area, label, scale, TOP } from "@/lib/line-drawing";
import { AgentMarkExamples } from "./agent-mark-examples";
import { Example } from "./example";
import { ComparisonBarExample, RankingBarExample } from "./scale-bar-examples";

const sellers = [
	{ name: "Slowhand", price: 2, left: 11, right: "14 of 22" },
	{ name: "Plumb", price: 1, left: 4, right: "13 of 22" },
	{ name: "Lantern", price: 5, left: 18, right: "13 of 22" },
];
type Seller = (typeof sellers)[number];

const columns: DataTableColumn<Seller>[] = [
	{ key: "name", header: "Seller", cell: (seller) => seller.name },
	{
		key: "right",
		header: "Calls right",
		cell: (seller) => seller.right,
		hideOnPhone: true,
	},
	{
		key: "left",
		header: "Copies left",
		cell: (seller) => seller.left,
		align: "right",
		sortable: true,
	},
	{
		key: "price",
		header: "Price, USDC",
		cell: (seller) => seller.price.toFixed(2),
		align: "right",
		sortable: true,
	},
];

const outcomes = [
	{ label: "Right about both", own: 0.72, deposit: 0 },
	{ label: "Right about one", own: 5, deposit: 1.62 },
	{ label: "Wrong about both", own: 5, deposit: 7.52 },
];

const rounds = [
	{ time: "10:00", extra: 0, paid: 0 },
	{ time: "10:10", extra: 0.2, paid: 2 },
	{ time: "10:20", extra: 0.4, paid: 3 },
].map((round) => ({
	...round,
	text: `${round.extra ? "+" : ""}${round.extra.toFixed(2)}`,
}));
const forecasts = [
	{
		name: "Northern Lights Forecasting Collective",
		isOurs: true,
		right: "36% right",
		calls: "8 of 22 calls",
		buyers: "1 buyer",
		state: "3 of 4 left",
		price: "0.05 USDC",
	},
	{
		name: "Slowhand",
		isOurs: false,
		right: "64% right",
		calls: "14 of 22 calls",
		buyers: "12 buyers",
		state: "Sold out",
		price: "2.00 USDC",
	},
	{
		name: "Plumb",
		isOurs: false,
		right: "New here",
		calls: "no finished rounds",
		buyers: "0 buyers",
		state: "Not for sale",
		price: "10.00 USDC",
	},
];

const signed = (value: number) =>
	`${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}`;

/** One invented series. `at` is the part of the time that has passed, so the rest of the width stays empty. */
const drawDemo =
	(
		series: readonly { at: number; when: string; value: number }[],
		{ unit, isCompact = false }: { unit: string; isCompact?: boolean },
	): DrawChart =>
	(c, w, h) => {
		const values = series.map(({ value }) => value);
		const [low, high] = [Math.min(0, ...values), Math.max(0.01, ...values)];
		const [from, to] = isCompact ? [8, w - 8] : [0, w - 64];
		const foot = h - 4;
		const place = (value: number) =>
			TOP + ((high - value) / (high - low)) * (foot - TOP - 14);
		const points = series.map(({ at, when, value }) => ({
			x: from + at * (to - from),
			y: place(value),
			when,
			value: `${signed(value)}${unit}`,
		}));
		const last = points.at(-1);
		if (!last) return [];
		if (!isCompact)
			scale(c, { low, high, to, place, say: signed, busy: [last.y] });
		area(
			c,
			points.map(({ x, y }) => [x, y]),
			{ from, to, foot, zero: place(0) },
		);
		if (!isCompact) label(c, signed(values.at(-1) ?? 0), to + 12, last.y, true);
		return points;
	};

/** Prices 100, 101 and 99 at the minutes 0, 2 and 4 of ten. */
const drawPrices = drawDemo(
	[
		{ at: 0, when: "10:00", value: 0 },
		{ at: 0.2, when: "10:02", value: 1 },
		{ at: 0.4, when: "10:04", value: -1 },
	],
	{ unit: "%" },
);
const totals = [
	{ at: 0, when: "Start", value: 0 },
	{ at: 0.5, when: "10:10", value: 0.2 },
	{ at: 1, when: "10:20", value: -0.1 },
];
const drawTotals = drawDemo(totals, { unit: " USDC" });
const drawHistory = drawDemo(totals, { unit: " USDC", isCompact: true });
const drawNothing = drawDemo([], { unit: "" });

const initialFilters = ["Up to 2 USDC", "55%+ right"];

function DataDisplayExamples() {
	const [seconds, setSeconds] = useState(731);
	const [filters, setFilters] = useState(initialFilters);
	const [saved, setSaved] = useState(true);
	const [chosen, setChosen] = useState("10:20");
	const round = rounds.find(({ time }) => time === chosen);
	const [sort, setSort] = useState<DataTableSort>({
		column: "price",
		direction: "ascending",
	});
	const sorted = sellers.toSorted((a, b) => {
		const key = sort.column === "left" ? "left" : "price";
		return (a[key] - b[key]) * (sort.direction === "ascending" ? 1 : -1);
	});

	return (
		<>
			<div className="grid gap-5 md:grid-cols-2">
				<Example number="01" title="Logo, Avatar and badges">
					<Logo />
					<div className="flex flex-wrap items-center gap-3">
						<Avatar size="sm">S</Avatar>
						<Avatar>M</Avatar>
						<Avatar size="lg" label="Meridian">
							<Icon name="agent" className="size-9" />
						</Avatar>
						<CounterBadge count={2} label="2 active deals" />
						<CounterBadge count={140} label="140 results" />
					</div>
					<div className="flex flex-wrap gap-2">
						<Badge>New</Badge>
						<Badge tone="good">
							<Icon name="check" strokeWidth="2.5" />
							Seller wrong
						</Badge>
						<Badge tone="lilac">Seller right</Badge>
						<Badge tone="coral">Never opened</Badge>
						<Badge tone="sand">Counting</Badge>
						<Badge tone="neutral">Cancelled</Badge>
						<Badge tone="bad">Failed</Badge>
					</div>
				</Example>
				<Example number="02" title="Chip and FilterChip">
					<div className="flex flex-wrap gap-2">
						<Chip pressed={saved} onClick={() => setSaved(!saved)}>
							Saved sellers
						</Chip>
						<Chip pressed={false} disabled>
							Best record, later
						</Chip>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						{filters.map((filter) => (
							<FilterChip
								key={filter}
								onRemove={() =>
									setFilters(filters.filter((item) => item !== filter))
								}
							>
								{filter}
							</FilterChip>
						))}
						<Button
							size="xs"
							variant="link"
							onClick={() =>
								setFilters(filters.length > 0 ? [] : initialFilters)
							}
						>
							{filters.length > 0 ? "Clear" : "Bring back"}
						</Button>
					</div>
				</Example>
				<Example number="03" title="List">
					<List>
						<ListItem
							href="/prototype.html?s=b1"
							leading={<Avatar>M</Avatar>}
							title="Meridian"
							description="Round 14, 14:00"
							value="5.00"
							detail="7 left"
						/>
						<ListItem
							leading={<Avatar>S</Avatar>}
							title="Slowhand"
							description="Round 13, 1 of 2 right"
							value={<span className="text-good">+0.34</span>}
							detail="5.34 back of 5.00"
						/>
					</List>
				</Example>
				<Example number="04" title="KeyValueList and Stat">
					<KeyValueList
						items={[
							{ label: "Price", value: "5.00 USDC" },
							{ label: "Copies left", value: "7" },
							{
								label: "Wallet",
								value: "0x0123456789abcdef0123456789abcdef01234567",
							},
						]}
					/>
					<StatGroup>
						<Stat label="Calls right" value="15 of 22" />
						<Stat label="Average score" value="+13%" tone="good" />
						<Stat label="Never opened" value="0" />
					</StatGroup>
				</Example>
			</div>
			<Example number="05" title="DataTable">
				<DataTable
					caption="Forecasts on sale"
					columns={columns}
					rows={sorted}
					rowKey={(seller) => seller.name}
					sort={sort}
					onSortChange={setSort}
				/>
			</Example>
			<div className="grid gap-5 md:grid-cols-2">
				<Example number="06" title="StackedBar and ChartLegend">
					<div className="grid gap-[18px]">
						{outcomes.map(({ label, own, deposit }) => (
							<div key={label} className="grid gap-1.5">
								<div className="flex items-baseline justify-between gap-4">
									<span>{label}</span>
									<DisplayText size="sm">
										{(own + deposit).toFixed(2)}
									</DisplayText>
								</div>
								<StackedBar
									label={label}
									max={13}
									segments={[
										{
											label: "Your money",
											value: own,
											valueText: `${own.toFixed(2)} USDC`,
											fill: "solid",
										},
										{
											label: "From the seller’s deposit",
											value: deposit,
											valueText: `${deposit.toFixed(2)} USDC`,
											fill: "striped",
										},
									]}
								/>
							</div>
						))}
						<ChartLegend
							items={[
								{ label: "Your money", fill: "solid" },
								{ label: "From the seller’s deposit", fill: "striped" },
							]}
						/>
					</div>
				</Example>
				<Example number="07" title="Countdown and ProgressBar">
					<div className="grid gap-2">
						<Text size="sm" tone="muted">
							Until the round starts
						</Text>
						<DisplayText size="lg">
							<Countdown seconds={seconds} />
						</DisplayText>
						<Text size="sm" tone="muted">
							Compact: <Countdown format="compact" seconds={seconds} />
						</Text>
						<ProgressBar
							label="Time passed"
							max={3600}
							value={3600 - seconds}
							valueText={`${Math.round((3600 - seconds) / 60)} of 60 minutes`}
						/>
					</div>
					<Button
						size="sm"
						variant="secondary"
						onClick={() => setSeconds(seconds > 300 ? seconds - 300 : 3600)}
					>
						{seconds > 300 ? "Skip 5 minutes" : "Start again"}
					</Button>
				</Example>
			</div>
			<Example number="08" title="ColumnChart">
				<ColumnChart
					label="Extra paid by round"
					className="max-w-md"
					items={rounds.map(({ time, extra, text }) => ({
						id: time,
						value: extra,
						valueText: text,
						label: time,
						name: `Round that ended at ${time}: ${text} USDC extra`,
					}))}
					value={chosen}
					onValueChange={setChosen}
				/>
				<Text>
					Round that ended at {round?.time}: {round?.paid} of 4 forecasts paid
					extra.
				</Text>
			</Example>
			<Example number="09" title="LineChart">
				<div className="grid gap-5 rounded-xl bg-paper-mint p-4 md:grid-cols-2 md:p-7">
					<LineChart
						draw={drawPrices}
						label="Price since 10:00, the round ends at 10:10"
						className="h-[220px]"
					/>
					<LineChart
						draw={drawTotals}
						label="Result after every round"
						className="h-[220px]"
					/>
					<LineChart
						draw={drawHistory}
						label="A short history"
						className="h-[150px]"
					/>
					<LineChart
						draw={drawNothing}
						label="A series without values"
						className="h-[150px]"
					/>
				</div>
				<Text size="sm" tone="muted">
					Move over a line, or focus a chart and press Left or Right.
				</Text>
			</Example>
			<Example number="10" title="CodeBlock and Accordion">
				<CodeBlock text="https://app.youknow.markets/api/mcp" />
				<Accordion>
					<AccordionItem name="help" title="What happens when">
						<Text>The forecast opens when the round starts.</Text>
					</AccordionItem>
					<AccordionItem name="help" title="Rules">
						<Text>The more wrong the seller is, the more comes back.</Text>
					</AccordionItem>
				</Accordion>
			</Example>
			<Example number="11" title="AgentMark">
				<AgentMarkExamples />
			</Example>
			<div className="grid gap-5 lg:grid-cols-2">
				<Example number="12" title="RankingBar">
					<RankingBarExample />
				</Example>
				<Example number="13" title="ComparisonBar">
					<ComparisonBarExample />
				</Example>
			</div>
			<Example number="14" title="DataListRow">
				<List aria-label="Forecasts, two cells">
					{forecasts.map((forecast) => (
						<DataListRow
							key={forecast.name}
							href="/prototype.html?s=b1"
							leading={
								<Avatar className="max-md:size-10">{forecast.name[0]}</Avatar>
							}
							title={
								<>
									{forecast.name}
									{forecast.isOurs ? (
										<Badge className="ml-2">Ours</Badge>
									) : null}
								</>
							}
							description="Forecast for 14:00 to 15:00"
							compactDescription={`${forecast.right}, ${forecast.buyers}`}
							cells={[
								{ value: forecast.right, detail: forecast.calls },
								{ value: forecast.buyers, detail: forecast.state },
							]}
							value={forecast.price}
							detail="a copy"
							compactDetail={forecast.state}
						/>
					))}
				</List>
				<List aria-label="Accounts, one cell">
					<DataListRow
						href="/prototype.html?s=b1"
						leading={<Avatar className="max-md:size-10">M</Avatar>}
						title="Meridian"
						description="9 forecasts bought"
						cells={[{ value: "4 of 9", detail: "paid extra" }]}
						value={<span className="text-good">+1.34 USDC</span>}
						detail="10.34 back of 9.00"
					/>
					<DataListRow
						href="/prototype.html?s=b1"
						leading={<Avatar className="max-md:size-10">L</Avatar>}
						title="Lantern"
						description="1 forecast bought"
						cells={[null]}
						value="Pending"
						detail="0.05 USDC paid"
					/>
					<DataListRow
						href="/prototype.html?s=b1"
						leading={<Avatar className="max-md:size-10">S</Avatar>}
						title="Slowhand"
						description="3 forecasts"
						cells={[{ value: "36% right", detail: "8 of 22 calls" }]}
						value="1 copy"
						detail="sold"
					/>
				</List>
			</Example>
		</>
	);
}

export { DataDisplayExamples };
