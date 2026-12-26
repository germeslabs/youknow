"use client";

import type { ReactNode } from "react";
import {
	type DealOutcome,
	DealRow,
	ForecastRow,
	MarketTabs,
	type MarketView,
	PerformanceLegend,
	RoundCountdown,
	RoundSelector,
	type SellerRecord,
} from "#/features/market";
import { type Asset, AssetPair, PriceChange } from "#/features/product-display";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/state";
import { sellerCells, symbolsOf } from "./cells";
import { type FilterState, MarketList } from "./market-list";
import { useReached } from "./use-reached";

/** Data that is more than a minute behind is old: docs/specs/site.md, section 7. */
const FRESH_SECONDS = 60;

export type MarketRound = {
	id: string;
	assets: readonly Asset[];
	/** The coin that the others are compared with. Leave out for the dollar. */
	benchmark?: string;
	/** From start to end in the time zone of the person, "14:00 to 14:55". */
	time: string;
	/** Unix seconds. */
	salesCloseAt: number;
	startAt: number;
	endAt: number;
};

/** A sealed forecast that can be delivered. The page leaves out the others: nobody may buy them. */
export type MarketForecast = {
	id: string;
	seller: string;
	/** In the units of USDC. */
	price: bigint;
	sold: number;
	copies: number;
	isBought?: boolean;
	boughtBefore?: boolean;
	record?: SellerRecord;
	href: string;
};

export type FinishedRound = {
	id: string;
	assets: readonly Asset[];
	time: string;
	/** Percent for each coin in the order of `assets`. Null when the round was cancelled. */
	changes: readonly string[] | null;
};

export type FinishedForecast = {
	id: string;
	seller: string;
	price: bigint;
	/** What a buyer got back for one copy. */
	back: bigint;
	outcome: DealOutcome;
	boughtBefore?: boolean;
	record?: SellerRecord;
	href: string;
};

type RoundWithForecasts = {
	round: MarketRound;
	forecasts: readonly MarketForecast[];
};

export type MarketData = {
	/** Unix seconds up to which the data is complete. */
	asOf: number;
	/** Null when no round is on sale. */
	sale: RoundWithForecasts | null;
	/** When the next sale starts, if anybody knows it. */
	nextSaleAt: number | null;
	running: RoundWithForecasts | null;
	/** The chosen finished round, and all of them for the menu, the latest first. */
	finished: {
		round: FinishedRound;
		forecasts: readonly FinishedForecast[];
	} | null;
	finishedRounds: readonly FinishedRound[];
};

export type MarketBoardProps = FilterState & {
	view: MarketView;
	onViewChange: (view: MarketView) => void;
	/** `error` also when nothing was read yet: `asOf` is null then. */
	data: MarketData | "loading" | "error";
	onRetry: () => void;
	onRoundChange: (id: string) => void;
	/** Set when the person is known, so that the filter "Bought before" makes sense. */
	knowsDeals?: boolean;
	/** Place of the title in the outline of the page. */
	level?: 1 | 2;
};

function namesOf(assets: readonly Asset[]) {
	return new Intl.ListFormat("en-GB").format(symbolsOf(assets));
}

/** The question comes from the round: its coins, and what they are compared with. */
function questionOf({ assets, benchmark }: MarketRound) {
	return benchmark
		? `Will ${namesOf(assets)} do better than ${benchmark}?`
		: `Will ${namesOf(assets)} go up?`;
}

const strong = "font-semibold text-ink";

function SaleHeading({ round, level }: { round: MarketRound; level?: 1 | 2 }) {
	const isClosed = useReached(round.salesCloseAt);
	return (
		<PageHeader
			level={level}
			title={questionOf(round)}
			description={
				<>
					{round.time}. {isClosed ? "Sales are closed." : "Sales close in "}
					{isClosed ? null : (
						<RoundCountdown until={round.salesCloseAt} className={strong} />
					)}
				</>
			}
		/>
	);
}

function heading(
	view: MarketView,
	data: MarketBoardProps["data"],
	level?: 1 | 2,
) {
	const ready = typeof data === "string" ? undefined : data;
	if (view === "finished")
		return (
			<PageHeader
				level={level}
				title="Finished rounds"
				description="What a buyer won or paid with each seller."
			/>
		);
	if (view === "running")
		return (
			<PageHeader
				level={level}
				title={
					ready?.running
						? `${namesOf(ready.running.round.assets)}, running`
						: "Running round"
				}
				description={
					ready?.running ? (
						<>
							{ready.running.round.time}. Ends in{" "}
							<RoundCountdown
								until={ready.running.round.endAt}
								className={strong}
							/>
							. Only buyers can read these forecasts now.
						</>
					) : null
				}
			/>
		);
	return ready?.sale ? (
		<SaleHeading round={ready.sale.round} level={level} />
	) : (
		<PageHeader level={level} title="Forecasts on sale" />
	);
}

function NoSale({ nextSaleAt }: { nextSaleAt: number | null }) {
	return (
		<EmptyState title="No round is on sale" level={3}>
			{nextSaleAt === null ? (
				"There is no next round yet. Finished rounds are still here."
			) : (
				<>
					The next one opens in{" "}
					<RoundCountdown until={nextSaleAt} className={strong} />.
				</>
			)}
		</EmptyState>
	);
}

function hasRecords(items: readonly { record?: SellerRecord }[]) {
	return items.some((item) => item.record !== undefined);
}

function toItems(
	{ round, forecasts }: RoundWithForecasts,
	knowsCopies: boolean,
) {
	const symbols = symbolsOf(round.assets);
	return forecasts.map((forecast) => ({
		...forecast,
		symbols,
		copiesLeft: knowsCopies
			? Math.max(0, forecast.copies - forecast.sold)
			: undefined,
	}));
}

function SaleView({
	sale,
	isOld,
	knowsDeals,
	...state
}: FilterState & {
	sale: RoundWithForecasts;
	isOld: boolean;
	knowsDeals: boolean;
}) {
	const isClosed = useReached(sale.round.salesCloseAt);
	const records = hasRecords(sale.forecasts);
	return (
		<MarketList
			{...state}
			items={toItems(sale, true)}
			options={{
				sorts: records ? ["price", "copies", "record"] : ["price", "copies"],
				records,
				boughtBefore: knowsDeals,
			}}
			noun="forecasts"
			label="Forecasts on sale"
			empty={
				<EmptyState title="Nobody sells in this round yet" level={3}>
					Forecasts appear here as soon as a seller puts one on sale.
				</EmptyState>
			}
			footer={records ? <PerformanceLegend /> : null}
			renderRow={({ copiesLeft = 0, ...forecast }) => (
				<ForecastRow
					key={forecast.id}
					{...sellerCells(forecast.seller)}
					coins={<AssetPair assets={sale.round.assets} />}
					price={forecast.price}
					copies={{ left: copiesLeft, total: forecast.copies }}
					status={
						forecast.isBought
							? "bought"
							: copiesLeft === 0
								? "sold-out"
								: isClosed
									? "closed"
									: isOld
										? "paused"
										: "sale"
					}
					record={forecast.record}
					href={forecast.href}
				/>
			)}
		/>
	);
}

function RunningView({
	running,
	knowsDeals,
	...state
}: FilterState & { running: RoundWithForecasts; knowsDeals: boolean }) {
	const records = hasRecords(running.forecasts);
	return (
		<MarketList
			{...state}
			items={toItems(running, false)}
			options={{
				sorts: records ? ["price", "record"] : ["price"],
				records,
				boughtBefore: knowsDeals,
			}}
			noun="forecasts"
			label="Running forecasts"
			empty={
				<EmptyState title="Nobody sold in this round" level={3}>
					See what is on sale for the next one.
				</EmptyState>
			}
			footer={records ? <PerformanceLegend /> : null}
			renderRow={(forecast) => (
				<ForecastRow
					key={forecast.id}
					{...sellerCells(forecast.seller)}
					coins={<AssetPair assets={running.round.assets} />}
					price={forecast.price}
					status={forecast.isBought ? "ready" : "sealed"}
					record={forecast.record}
					href={forecast.href}
				/>
			)}
		/>
	);
}

function FinishedView({
	finished: { round, forecasts },
	rounds,
	onRoundChange,
	knowsDeals,
	...state
}: FilterState & {
	finished: NonNullable<MarketData["finished"]>;
	rounds: readonly FinishedRound[];
	onRoundChange: (id: string) => void;
	knowsDeals: boolean;
}) {
	const symbols = symbolsOf(round.assets);
	const items = forecasts
		.map((forecast) => ({ ...forecast, symbols }))
		// What buyers won most comes first.
		.sort((a, b) => Number(b.back - b.price - (a.back - a.price)));
	return (
		<MarketList
			{...state}
			items={items}
			options={{
				sorts: [],
				records: hasRecords(forecasts),
				boughtBefore: knowsDeals,
			}}
			noun="forecasts"
			label="Results of the round"
			lead={
				<RoundSelector
					rounds={rounds.map((option) => ({
						id: option.id,
						label: `${option.time}, ${namesOf(option.assets)}`,
					}))}
					value={round.id}
					onValueChange={onRoundChange}
				>
					{round.changes === null
						? `Cancelled, no price for ${namesOf(round.assets)}`
						: round.assets.map((asset, index) => (
								<span key={asset.symbol}>
									<AssetPair assets={[asset]} />{" "}
									<PriceChange percent={round.changes?.[index] ?? "0"} />
								</span>
							))}
				</RoundSelector>
			}
			empty={
				<EmptyState title="Nobody sold in this round" level={3}>
					Choose another round above.
				</EmptyState>
			}
			renderRow={(forecast) => {
				const { avatar, seller } = sellerCells(forecast.seller);
				return (
					<DealRow
						key={forecast.id}
						avatar={avatar}
						title={seller}
						coins={<AssetPair assets={round.assets} />}
						state={{
							kind: "finished",
							outcome: forecast.outcome,
							paid: forecast.price,
							back: forecast.back,
						}}
						href={forecast.href}
					/>
				);
			}}
		/>
	);
}

function Views({
	view,
	data,
	onRetry,
	onRoundChange,
	knowsDeals = false,
	...state
}: Omit<MarketBoardProps, "data" | "onViewChange" | "level"> & {
	data: MarketData;
}) {
	const isOld = useReached(data.asOf + FRESH_SECONDS);
	let content: ReactNode;
	if (view === "sale")
		content = data.sale ? (
			<SaleView
				{...state}
				sale={data.sale}
				isOld={isOld}
				knowsDeals={knowsDeals}
			/>
		) : (
			<NoSale nextSaleAt={data.nextSaleAt} />
		);
	else if (view === "running")
		content = data.running ? (
			<RunningView {...state} running={data.running} knowsDeals={knowsDeals} />
		) : (
			<EmptyState title="No round is running" level={3}>
				A round starts when its sales are over.
			</EmptyState>
		);
	else
		content = data.finished ? (
			<FinishedView
				{...state}
				finished={data.finished}
				rounds={data.finishedRounds}
				onRoundChange={onRoundChange}
				knowsDeals={knowsDeals}
			/>
		) : (
			<EmptyState title="No finished rounds yet" level={3}>
				Results appear here after the first round.
			</EmptyState>
		);
	return (
		<div className="grid min-w-0 gap-5">
			{isOld ? (
				<Alert
					live
					tone="warning"
					title="You see old data"
					action={
						<Button size="sm" variant="outline" onClick={onRetry}>
							Check again
						</Button>
					}
				>
					The last update is more than a minute old. You can look around, but
					not buy until there is a new one.
				</Alert>
			) : null}
			{content}
		</div>
	);
}

/** The market: rounds on sale, running and finished. What was chosen comes from the page and goes back to it. */
export function MarketBoard({
	view,
	onViewChange,
	level,
	data,
	...props
}: MarketBoardProps) {
	return (
		<MarketTabs
			value={view}
			onValueChange={onViewChange}
			heading={heading(view, data, level)}
		>
			{data === "loading" ? (
				<LoadingState title="Loading the market" level={3} />
			) : data === "error" ? (
				<ErrorState
					title="We can’t check it now"
					level={3}
					onRetry={props.onRetry}
				>
					The market may still have forecasts. Try again in a moment.
				</ErrorState>
			) : (
				<Views {...props} view={view} data={data} />
			)}
		</MarketTabs>
	);
}
