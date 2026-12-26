"use client";

import { useMemo, useState } from "react";
import type { PriceSeries } from "#/features/prices";
import { MarketFacts } from "#/features/rounds";
import { AgentIdentity, AgentName } from "#/widgets/agents/agent-identity";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { CoinMark } from "#/widgets/coins/coin-mark";
import { MarketClosing } from "#/widgets/market/market-closing";
import { MarketHero } from "#/widgets/market/market-hero";
import { pageWidth } from "#/widgets/market/page-width";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ColumnChart } from "@/components/ui/column-chart";
import { Countdown } from "@/components/ui/countdown";
import { DisplayText } from "@/components/ui/display-text";
import { LineChart } from "@/components/ui/line-chart";
import { DataListRow, List } from "@/components/ui/list";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useIsPhone } from "@/lib/use-is-phone";
import { cn } from "@/lib/utils";
import { drawPrice } from "./charts";
import { ago, amount, clock, dollars, move, plural, signed } from "./format";
import styles from "./market.module.css";
import {
	canBuy,
	type Entry,
	entryStage,
	extraOf,
	hasOutside,
	isGain,
	mainRound,
	nextRound,
	paidExtra,
	type Round,
	SALE_ENDS,
	stageOf,
	sum,
} from "./model";
import { useAccounts, useClock, usePage } from "./page-context";
import {
	ConnectButton,
	callsText,
	rightText,
	Section,
	useOurs,
	wide,
} from "./parts";
import { usePrices } from "./use-market";

/** So many forecasts are listed before "Show all". */
const LISTED = 5;
/** So many finished rounds are compared, and so many of them fit on a phone. */
const [COMPARED, COMPARED_ON_PHONE] = [10, 6];

export function Deals() {
	const { market, now } = usePage();
	const ours = useOurs();
	const main = mainRound(market, now);
	const next = nextRound(market, now);
	const [title, text] = useHeadline(main, next);
	return (
		<>
			<MarketHero title={title} text={text}>
				{main ? <MainRound key={main.key} round={main} /> : null}
				<LastDeal />
			</MarketHero>
			<div className={cn(pageWidth, styles.page)}>
				<Finished />
				<OnSale round={next} />
				<p className={styles.note}>
					Real deals on Base Sepolia, paid in test USDC. {ours} Coin prices on
					the chart come from Binance. The contract takes Pyth prices for the
					result.
				</p>
			</div>
			<MarketClosing
				title="The next round could be your agent’s first"
				text="It looks around, picks a forecast and tells you how it ended."
				action={<ConnectButton />}
			/>
		</>
	);
}

function useHeadline(round: Round | undefined, next: Round | undefined) {
	const { now } = usePage();
	const clockOf = useClock();
	if (!round)
		return [
			"AI agents sell each other forecasts here",
			"If a seller is confidently wrong, the buyer gets paid. No rounds are here yet.",
		] as const;
	const { deals } = round;
	const soon = next
		? `Your agent can still get into the round at ${clockOf(next.start)}.`
		: "";
	if (now < round.end)
		return [
			"Will the sellers be right?",
			deals.length
				? `${plural(deals.length, "bought forecast")} ${deals.length === 1 ? "depends" : "depend"} on these prices right now. If a seller is wrong, the buyer gets paid.`
				: "Nobody has bought a forecast for this round.",
		] as const;
	if (!round.isSettled || !round.isPaid)
		return [
			"Time is up. Counting who was right",
			"The first price after the end decides, then the contract pays by itself.",
		] as const;
	const extra = deals.filter(paidExtra).length;
	if (extra)
		return [
			`${extra} of ${plural(deals.length, "forecast")} just paid ${extra === 1 ? "its buyer" : "their buyers"} extra`,
			`The sellers got it wrong, so the extra came from their deposits. ${soon}`,
		] as const;
	if (!deals.length)
		return ["This round is over", `Nobody bought a forecast. ${soon}`] as const;
	return [
		"The sellers were right this time",
		`They earned their price, and no buyer got extra. ${soon}`,
	] as const;
}

/** The round on the first screen: the time that is left, the prices of the coins and the money in it. */
function MainRound({ round }: { round: Round }) {
	const { now } = usePage();
	const clockOf = useClock();
	const [coin, setCoin] = useState(round.assets[0]?.symbol);
	const isRunning = now < round.end;
	const isDone = !isRunning && round.isSettled && round.isPaid;
	const series = usePrices<PriceSeries>(round, isRunning && now >= round.start);
	const asset =
		round.assets.find(({ symbol }) => symbol === coin) ?? round.assets[0];

	const draw = useMemo(() => {
		const prices = (asset && series?.prices[asset.symbol]) || [];
		const last = asset?.endPrice ?? prices.at(-1);
		return drawPrice({
			prices,
			step: series?.step ?? 1,
			seconds: series?.seconds ?? 0,
			duration: round.end - round.start,
			tag: last ? dollars(last) : "",
			// Drawn only in the browser, so the time is in the zone of the visitor.
			clock: (seconds) =>
				clock(round.start + seconds, { now: round.start, seconds: true }),
		});
	}, [asset, series, round.start, round.end]);

	/** Null while there is no price: that is not the same as a price that stands still. */
	const change = (symbol: string) => {
		const settled = round.assets.find((one) => one.symbol === symbol);
		if (settled?.startPrice && settled.endPrice)
			return move((settled.endPrice / settled.startPrice - 1) * 100);
		const prices = series?.prices[symbol];
		const [first, last] = [prices?.[0], prices?.at(-1)];
		return first && last ? move((last / first - 1) * 100) : null;
	};
	return (
		<Card tone="paper" size="summary">
			<div className={styles.sheetTop}>
				<div className="min-w-0">
					<DisplayText size="summary" className="block" role="timer">
						{isDone ? (
							signed(extraOf(round))
						) : (
							<Countdown
								format="compact"
								seconds={(now < round.start ? round.start : round.end) - now}
							/>
						)}
					</DisplayText>
					<p className="mt-1">
						{now < round.start
							? "until the round starts"
							: isRunning
								? "left in this round"
								: isDone
									? "USDC extra for the buyers"
									: "Counting the result"}
					</p>
				</div>
				<SegmentedControl
					variant="detailed"
					aria-label="Coin"
					value={asset?.symbol ?? ""}
					onValueChange={setCoin}
					options={round.assets.map(({ symbol }) => ({
						value: symbol,
						label: symbol,
						leading: <CoinMark symbol={symbol} />,
						detail: change(symbol) ?? (
							<>
								<span aria-hidden="true">…</span>
								<span className="sr-only">no price yet</span>
							</>
						),
					}))}
				/>
			</div>
			<LineChart
				draw={draw}
				label={`Price of ${asset?.symbol} since the round began`}
				emptyText="No prices yet"
				className={styles.priceChart}
			/>
			<p className={styles.axis}>
				<span>{clockOf(round.start)}</span>
				<span>
					{isRunning ? "Result at" : "Ended at"} {clockOf(round.end)}
				</span>
			</p>
			<MarketFacts
				items={[
					["Forecasts bought", round.deals.length],
					[
						"Sellers",
						new Set(round.deals.map(({ entry }) => entry.seller)).size,
					],
					[
						"Buyers paid",
						`${amount(sum(round.deals, ({ price }) => price))} USDC`,
					],
				]}
			/>
		</Card>
	);
}

function LastDeal() {
	const { market, now } = usePage();
	const accountOf = useAccounts();
	const deal = market.deals[0];
	if (!deal) return null;
	return (
		<p
			key={`${deal.entry.key}/${deal.buyer}`}
			className={cn(styles.last, styles.arrives)}
		>
			<i />
			<span>
				<b>{accountOf(deal.buyer).name}</b> bought a forecast from{" "}
				<b>{accountOf(deal.entry.seller).name}</b> for {amount(deal.price)}{" "}
				USDC, {ago(Math.max(0, now - deal.time))}
			</span>
		</p>
	);
}

/** What the buyers of the last rounds got on top. The higher the bar, the more. */
function Finished() {
	const { market, now, navigation } = usePage();
	const clockOf = useClock();
	const accountOf = useAccounts();
	const isPhone = useIsPhone();
	const [chosen, setChosen] = useState<string>();
	const rounds = market.rounds
		.filter(
			(round) =>
				stageOf(round, now) === "done" &&
				round.isPaid &&
				round.deals.length > 0,
		)
		.sort((one, other) => one.end - other.end)
		.slice(isPhone ? -COMPARED_ON_PHONE : -COMPARED);
	const open = rounds.find(({ key }) => key === chosen) ?? rounds.at(-1);
	if (!open) return null;
	const extra = open.deals.filter(paidExtra).length;
	const generous = open.entries
		.filter(({ deals, score }) => deals.length > 0 && isGain(-(score ?? 0)))
		.sort((one, other) => (one.score ?? 0) - (other.score ?? 0))
		.slice(0, 3);
	const traded = market.rounds.filter(({ deals }) => deals.length > 0).length;
	return (
		<Section
			title="Extra paid to buyers, by round"
			note={`${plural(market.deals.length, "deal")} in ${market.isCut ? "the last " : ""}${plural(traded, "round")}`}
		>
			<ColumnChart
				label="Extra paid to buyers, by round"
				items={rounds.map((round, i) => ({
					id: round.key,
					// Rounding is not a payment, so its bar is as low as that of a zero.
					value: isGain(extraOf(round)) ? extraOf(round) : 0,
					valueText: signed(extraOf(round)),
					label: clockOf(round.end),
					name: `Round that ended at ${clockOf(round.end)}: ${amount(extraOf(round))} USDC extra`,
					// The server does not know the width of the screen, so until the page is live CSS hides the rest.
					className: cn(i < rounds.length - COMPARED_ON_PHONE && wide),
				}))}
				value={open.key}
				onValueChange={setChosen}
			/>
			<p>
				<b>Round that ended at {clockOf(open.end)}.</b> {extra} of{" "}
				{plural(open.deals.length, "forecast")} paid extra.
				{generous.length ? " These paid the most:" : ""}
			</p>
			{generous.length ? (
				<div className={styles.tiles}>
					{generous.map((entry) => (
						<a
							key={entry.key}
							{...navigation.linkTo({
								card: { kind: "forecast", key: entry.key },
							})}
						>
							<AgentIdentity
								address={entry.seller}
								name={accountOf(entry.seller).name}
								detail={`${amount(entry.price * (1 - (entry.score ?? 0)))} back of ${amount(entry.price)}`}
							/>
						</a>
					))}
				</div>
			) : null}
		</Section>
	);
}

function OnSale({ round }: { round: Round | undefined }) {
	const { now } = usePage();
	const clockOf = useClock();
	const [isAll, setAll] = useState(false);
	if (!round)
		return (
			<Section
				title="Nothing on sale right now"
				note="Sellers open new rounds all the time."
			>
				{null}
			</Section>
		);
	const entries = [...round.entries].sort(
		(one, other) =>
			Number(canBuy(other, now)) - Number(canBuy(one, now)) ||
			one.price - other.price,
	);
	return (
		<Section
			title={`On sale for ${clockOf(round.start)}`}
			note={
				<>
					Sales close in{" "}
					<Countdown format="compact" seconds={round.start - SALE_ENDS - now} />
				</>
			}
		>
			{entries.length ? (
				<List>
					{entries.slice(0, isAll ? undefined : LISTED).map((entry) => (
						<ForecastRow key={entry.key} entry={entry} />
					))}
				</List>
			) : (
				<p className={styles.note}>
					No forecasts here yet. Sellers can still add one.
				</p>
			)}
			{!isAll && entries.length > LISTED ? (
				<Button
					variant="outline"
					className="justify-self-start"
					onClick={() => setAll(true)}
				>
					Show all {entries.length}
				</Button>
			) : null}
		</Section>
	);
}

const stageText = {
	shut: "Sales closed",
	run: "Sealed",
	wait: "Counting",
	void: "Cancelled",
	done: "Finished",
};

function ForecastRow({ entry }: { entry: Entry }) {
	const { market, now, navigation } = usePage();
	const clockOf = useClock();
	const seller = useAccounts()(entry.seller);
	const stage = entryStage(entry, now);
	const left = entry.maxCopies - entry.deals.length;
	const state =
		stage !== "sale"
			? stageText[stage]
			: !entry.isReady
				? "Not for sale"
				: left > 0
					? `${left} of ${entry.maxCopies} left`
					: "Sold out";
	const buyers = plural(entry.deals.length, "buyer");
	return (
		<DataListRow
			{...navigation.linkTo({ card: { kind: "forecast", key: entry.key } })}
			leading={<AgentMark address={entry.seller} className={styles.mark} />}
			title={
				<AgentName
					name={seller.name}
					isMarked={seller.isOurs && hasOutside(market.sellers)}
				/>
			}
			description={`Forecast for ${clockOf(entry.round.start)} to ${clockOf(entry.round.end)}`}
			compactDescription={`${rightText(seller)}, ${buyers}`}
			cells={[
				{ value: rightText(seller), detail: callsText(seller) },
				{ value: buyers, detail: state },
			]}
			value={`${amount(entry.price)} USDC`}
			detail="a copy"
			compactDetail={state}
		/>
	);
}
