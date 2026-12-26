"use client";

import { useMemo, useState } from "react";
import type { PriceSeries } from "#/features/prices";
import { RoundCountdown } from "#/features/rounds";
import { CoinMark } from "#/widgets/coins/coin-mark";
import { Card } from "@/components/ui/card";
import { LineChart } from "@/components/ui/line-chart";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { drawPrice } from "./charts";
import { amount, clock, dollars, move, signed } from "./format";
import styles from "./market.module.css";
import { extraOf, type Round } from "./model";
import { useClock, usePage } from "./page-context";
import { Facts } from "./parts";
import { changeOf, figuresOf, roundClock } from "./round-state";
import { usePrices } from "./use-market";

/** The round on the first screen: the time that is left, the prices of the coins and the money in it. */
export function LiveRound({ round }: { round: Round }) {
	const { now } = usePage();
	const [coin, setCoin] = useState(round.assets[0]?.symbol);
	const { phase, seconds } = roundClock(round, now);
	const series = usePrices<PriceSeries>(round, phase === "running");
	const asset =
		round.assets.find(({ symbol }) => symbol === coin) ?? round.assets[0];
	const { bought, sellers, paid } = figuresOf(round);
	return (
		<Card tone="paper" size="summary">
			<div className={styles.sheetTop}>
				<RoundCountdown
					phase={phase}
					seconds={seconds}
					extra={signed(extraOf(round))}
				/>
				<SegmentedControl
					variant="detailed"
					aria-label="Coin"
					value={asset?.symbol ?? ""}
					onValueChange={setCoin}
					options={round.assets.map(({ symbol }) => {
						const change = changeOf(round, series, symbol);
						return {
							value: symbol,
							label: symbol,
							leading: <CoinMark symbol={symbol} />,
							detail:
								change === null ? (
									<>
										<span aria-hidden="true">…</span>
										<span className="sr-only">no price yet</span>
									</>
								) : (
									move(change)
								),
						};
					})}
				/>
			</div>
			<RoundPriceChart
				round={round}
				asset={asset}
				series={series}
				isOver={phase === "counting" || phase === "done"}
			/>
			<Facts
				items={[
					["Forecasts bought", bought],
					["Sellers", sellers],
					["Buyers paid", `${amount(paid)} USDC`],
				]}
			/>
		</Card>
	);
}

/** The price of one coin from the start of the round. The empty part on the right is the time that is left. */
function RoundPriceChart({
	round,
	asset,
	series,
	isOver,
}: {
	round: Round;
	asset: Round["assets"][number] | undefined;
	series: PriceSeries | undefined;
	isOver: boolean;
}) {
	const clockOf = useClock();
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
	return (
		<>
			<LineChart
				draw={draw}
				label={`Price of ${asset?.symbol} since the round began`}
				emptyText="No prices yet"
				className={styles.priceChart}
			/>
			<p className={styles.axis}>
				<span>{clockOf(round.start)}</span>
				<span>
					{isOver ? "Ended at" : "Result at"} {clockOf(round.end)}
				</span>
			</p>
		</>
	);
}
