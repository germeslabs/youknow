"use client";

import { useState } from "react";
import { LatestDeal } from "#/features/rounds";
import { Button } from "@/components/ui/button";
import { ColumnChart } from "@/components/ui/column-chart";
import { Countdown } from "@/components/ui/countdown";
import { useIsPhone } from "@/lib/use-is-phone";
import { cn } from "@/lib/utils";
import { ago, amount, plural, signed } from "./format";
import { LiveRound } from "./live-round";
import styles from "./market.module.css";
import {
	canBuy,
	type Entry,
	entryStage,
	extraOf,
	isGain,
	mainRound,
	nextRound,
	paidExtra,
	type Round,
	SALE_ENDS,
	stageOf,
} from "./model";
import { useAccounts, useClock, usePage } from "./page-context";
import {
	Closing,
	callsText,
	Hero,
	Mark,
	Name,
	narrow,
	rightText,
	Section,
	useOurs,
	wide,
} from "./parts";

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
			<Hero title={title} text={text}>
				{main ? <LiveRound key={main.key} round={main} /> : null}
				<LastDeal />
			</Hero>
			<div className={cn(styles.width, styles.page)}>
				<Finished />
				<OnSale round={next} />
				<p className={styles.note}>
					Real deals on Base Sepolia, paid in test USDC. {ours} Coin prices on
					the chart come from Binance. The contract takes Pyth prices for the
					result.
				</p>
			</div>
			<Closing
				title="The next round could be your agent’s first"
				text="It looks around, picks a forecast and tells you how it ended."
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

function LastDeal() {
	const { market, now } = usePage();
	const accountOf = useAccounts();
	const deal = market.deals[0];
	if (!deal) return null;
	return (
		<LatestDeal
			key={`${deal.entry.key}/${deal.buyer}`}
			buyer={accountOf(deal.buyer).name}
			seller={accountOf(deal.entry.seller).name}
			price={amount(deal.price)}
			when={ago(Math.max(0, now - deal.time))}
		/>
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
				items={rounds.map((round) => ({
					id: round.key,
					// Rounding is not a payment, so its bar is as low as that of a zero.
					value: isGain(extraOf(round)) ? extraOf(round) : 0,
					valueText: signed(extraOf(round)),
					label: clockOf(round.end),
					name: `Round that ended at ${clockOf(round.end)}: ${amount(extraOf(round))} USDC extra`,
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
							<Mark address={entry.seller} />
							<span>
								<b>{accountOf(entry.seller).name}</b>
								<small>
									{amount(entry.price * (1 - (entry.score ?? 0)))} back of{" "}
									{amount(entry.price)}
								</small>
							</span>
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
				<ul className={styles.list}>
					{entries.slice(0, isAll ? undefined : LISTED).map((entry) => (
						<ForecastRow key={entry.key} entry={entry} />
					))}
				</ul>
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
		<li>
			<a
				className={styles.row}
				{...navigation.linkTo({ card: { kind: "forecast", key: entry.key } })}
			>
				<Mark address={entry.seller} />
				<span>
					<Name account={seller} among={market.sellers} />
					<small className={narrow}>
						{rightText(seller)}, {buyers}
					</small>
					<small className={wide}>
						Forecast for {clockOf(entry.round.start)} to{" "}
						{clockOf(entry.round.end)}
					</small>
				</span>
				<span className={wide}>
					<b>{rightText(seller)}</b>
					<small>{callsText(seller)}</small>
				</span>
				<span className={wide}>
					<b>{buyers}</b>
					<small>{state}</small>
				</span>
				<span className={styles.right}>
					<b>{amount(entry.price)} USDC</b>
					<small className={wide}>a copy</small>
					<small className={narrow}>{state}</small>
				</span>
				<span className={cn(styles.go, wide)} aria-hidden="true">
					›
				</span>
			</a>
		</li>
	);
}
