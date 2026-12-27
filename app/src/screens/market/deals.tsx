"use client";

import type { PriceSeries } from "#/features/prices";
import { MarketFacts, RoundCountdown } from "#/features/rounds";
import { AgentName } from "#/widgets/agents/agent-identity";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { Engraving } from "#/widgets/banknotes/engraving";
import { CoinMark } from "#/widgets/coins/coin-mark";
import { MarketHero } from "#/widgets/market/market-hero";
import { pageWidth } from "#/widgets/market/page-width";
import { Card } from "@/components/ui/card";
import { Countdown } from "@/components/ui/countdown";
import { DataListRow, List } from "@/components/ui/list";
import { cn } from "@/lib/utils";
import { Ending } from "./ending";
import { drawRibbon, drawStar } from "./engravings";
import { ForecastSpread } from "./forecast-spread";
import { availabilityOf, offersOf } from "./forecast-state";
import { ago, amount, move, plural, signed, total } from "./format";
import market from "./market.module.css";
import {
	type Deal,
	type Entry,
	extraOf,
	hasOutside,
	mainRound,
	nextRound,
	paidExtra,
	type Round,
	SALE_ENDS,
} from "./model";
import { useMore } from "./more";
import { useAccounts, useClock, usePage } from "./page-context";
import styles from "./pages.module.css";
import { callsText, rightText, useOurs } from "./parts";
import { RoundMoney, RoundPrices } from "./round-charts";
import { changeOf, figuresOf, roundClock } from "./round-state";
import { Section } from "./section";
import { usePrices } from "./use-market";

export function Deals() {
	const { market, now } = usePage();
	const ours = useOurs();
	const main = mainRound(market, now);
	const next = nextRound(market, now);
	const [title, text] = useHeadline(main, market.isBehind ? undefined : next);
	const series = usePrices<PriceSeries>(
		main,
		main !== undefined && roundClock(main, now).phase === "running",
	);
	return (
		<>
			<MarketHero size="headline" title={title} text={text}>
				{main ? <LiveRound round={main} series={series} /> : null}
			</MarketHero>
			{main ? (
				<div
					className={cn(
						pageWidth,
						"grid gap-section py-section md:gap-section-lg md:py-section-lg",
					)}
				>
					<RoundPrices round={main} series={series} />
					{next?.entries.length && !market.isBehind ? (
						<OnSale key={next.key} round={next} />
					) : null}
					<ForecastSpread />
					<RoundMoney />
					{market.closed.length ? <FinishedDeals /> : null}
				</div>
			) : null}
			<Ending draw={drawRibbon}>
				{" "}
				{ours} Prices during a round come from Binance, and the contract takes
				Pyth prices for the result.
			</Ending>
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

/** The round on the first screen: the time that is left, the money in it and how far each coin has moved. */
function LiveRound({
	round,
	series,
}: {
	round: Round;
	series: PriceSeries | undefined;
}) {
	const { now } = usePage();
	const clockOf = useClock();
	const { phase, seconds } = roundClock(round, now);
	const { bought, sellers, paid } = figuresOf(round);
	return (
		<Card tone="paper" size="summary" className={styles.best}>
			<div>
				<RoundCountdown
					phase={phase}
					seconds={seconds}
					extra={signed(extraOf(round))}
				/>
				<MarketFacts
					items={[
						["Forecasts bought", bought],
						["Sellers", sellers],
						["Buyers paid", `${total(paid)} USDC`],
					]}
				/>
			</div>
			<div className={styles.moves}>
				<p>Since {clockOf(round.start)}</p>
				<dl>
					{round.assets.map(({ symbol }) => {
						const change = changeOf(round, series, symbol);
						return (
							<div key={symbol}>
								<dt>
									<CoinMark symbol={symbol} className="size-6" />
									{symbol}
								</dt>
								<dd
									className={cn(
										change !== null && change > 0 && styles.good,
										change !== null && change < 0 && styles.bad,
									)}
								>
									{change === null ? (
										<>
											<span aria-hidden="true">…</span>
											<span className="sr-only">no price yet</span>
										</>
									) : (
										move(change)
									)}
								</dd>
							</div>
						);
					})}
				</dl>
			</div>
			<span aria-hidden="true" className={styles.plate}>
				<Engraving draw={drawStar} />
			</span>
		</Card>
	);
}

function OnSale({ round }: { round: Round }) {
	const { now } = usePage();
	const clockOf = useClock();
	const { shown, more } = useMore(offersOf(round, now));
	return (
		<Section
			title={`On sale for ${clockOf(round.start)}`}
			text={
				<>
					Sales close in{" "}
					<Countdown format="compact" seconds={round.start - SALE_ENDS - now} />
				</>
			}
		>
			<List>
				{shown.map((entry) => (
					<ForecastRow key={entry.key} entry={entry} />
				))}
			</List>
			{more}
		</Section>
	);
}

function ForecastRow({ entry }: { entry: Entry }) {
	const { market: data, now, navigation } = usePage();
	const clockOf = useClock();
	const seller = useAccounts()(entry.seller);
	const state = availabilityOf(entry, now);
	const buyers = plural(entry.deals.length, "buyer");
	return (
		<DataListRow
			{...navigation.linkTo({ card: { kind: "forecast", key: entry.key } })}
			leading={<AgentMark address={entry.seller} className={market.mark} />}
			title={
				<AgentName
					name={seller.name}
					isMarked={seller.isOurs && hasOutside(data.sellers)}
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

/** The deals with a final result, the newest first. */
function FinishedDeals() {
	const { closed, isCut } = usePage().market;
	const { shown, more } = useMore(closed);
	const { size } = new Set(closed.map(({ entry }) => entry.round));
	return (
		<Section
			title="How the last deals ended"
			text={`${plural(closed.length, "deal")} in ${isCut ? "the last " : ""}${plural(size, "round")}`}
		>
			<List>
				{shown.map((deal) => (
					<DealRow key={`${deal.entry.key}/${deal.buyer}`} deal={deal} />
				))}
			</List>
			{more}
		</Section>
	);
}

function DealRow({ deal }: { deal: Deal }) {
	const { now, navigation } = usePage();
	const accountOf = useAccounts();
	const { entry, buyer, price, back, gain, time } = deal;
	const seller = accountOf(entry.seller).name;
	const when = ago(Math.max(0, now - time));
	// A cancelled round gives back exactly the price.
	const [ending, look] = paidExtra(deal)
		? (["seller was wrong", styles.good] as const)
		: signed(gain) === "0.00"
			? (["money back", undefined] as const)
			: (["seller was right", styles.bad] as const);
	return (
		<DataListRow
			{...navigation.linkTo({ card: { kind: "forecast", key: entry.key } })}
			leading={<AgentMark address={buyer} className={market.mark} />}
			title={accountOf(buyer).name}
			description={`from ${seller}, ${when}`}
			compactDescription={`from ${seller}`}
			cells={[
				{ value: `${amount(price)} USDC`, detail: "paid" },
				{ value: `${amount(back ?? 0)} USDC`, detail: "came back" },
			]}
			value={<span className={look}>{signed(gain)} USDC</span>}
			detail={ending}
			compactDetail={`${amount(price)} paid`}
		/>
	);
}
