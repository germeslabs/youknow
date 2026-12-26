"use client";

import { type ReactNode, useMemo } from "react";
import {
	ForecastCalls,
	ForecastStatus,
	type ForecastStatusProps,
	MarketFacts,
	PurchaseHistory,
} from "#/features/rounds";
import { Countdown } from "@/components/ui/countdown";
import { LineChart } from "@/components/ui/line-chart";
import { buyerHistory, resultByRound, resultsOf } from "./buyer-results";
import { addUp, drawRecord } from "./charts";
import { type ForecastState, forecastState } from "./forecast-state";
import { amount, plural, signed } from "./format";
import styles from "./market.module.css";
import {
	type Account,
	callsOf,
	canBuy,
	type Entry,
	isGain,
	paidExtra,
	pastOf,
	SALE_ENDS,
	sum,
	totalsOf,
} from "./model";
import { useAccounts, useClock, usePage } from "./page-context";
import { SellerBars, verdict } from "./parts";
import type { View } from "./view";

/** A number and the line that led to it, one step for each round. */
function RecordChart({
	value,
	title,
	text,
	steps,
	label,
	from,
	to,
	hint,
}: {
	value: string;
	title: string;
	text: string;
	steps: Parameters<typeof drawRecord>[0];
	label: string;
	from: string;
	to: string;
	/** What it means to be above the dotted line. */
	hint: string;
}) {
	// The steps are new at every render. The chart is drawn again only when they say something else.
	const key = JSON.stringify(steps);
	const draw = useMemo(() => drawRecord(JSON.parse(key)), [key]);
	return (
		<div className={styles.stack}>
			<div className={styles.record}>
				<div className={styles.recordTop}>
					<b className={styles.big}>{value}</b>
					<p>
						<b>{title}</b>
						{text}
					</p>
				</div>
				<LineChart draw={draw} label={label} className={styles.recordChart} />
				<p className={styles.recordAxis}>
					<span>{from}</span>
					<span>{to}</span>
				</p>
			</div>
			<p className={styles.note}>{hint}</p>
		</div>
	);
}

/** Every right call lifts the line by one and every wrong one lowers it, so the dotted line is a coin flip. */
function SellerRecord({ seller }: { seller: Account }) {
	const clockOf = useClock();
	const past = pastOf(seller).filter((entry) =>
		callsOf(entry).some((right) => right !== null),
	);
	const [first, last] = [past[0], past.at(-1)];
	if (!first || !last) return null;
	let value = 0;
	const steps = [
		{ value, when: clockOf(first.round.start), text: "Start" },
		...past.map((entry) => {
			const calls = callsOf(entry).filter((right) => right !== null);
			value += sum(calls, (right) => (right ? 1 : -1));
			const right = calls.filter(Boolean).length;
			return {
				value,
				when: clockOf(entry.round.end),
				text: `${right} of ${calls.length} right`,
			};
		}),
	];
	const wrong = seller.calls - seller.rightCalls;
	return (
		<RecordChart
			value={`${Math.round(seller.share)}%`}
			title="of calls were right"
			text={`${seller.rightCalls} right, ${wrong} wrong`}
			steps={steps}
			label={`${seller.rightCalls} right calls and ${wrong} wrong calls`}
			from={clockOf(first.round.start)}
			to={clockOf(last.round.end)}
			hint="Above the dotted line: better than a coin flip."
		/>
	);
}

function SellerCard({ seller }: { seller: Account }) {
	const { now } = usePage();
	// What the buyers gained the seller lost, and the other way round.
	const earned = -totalsOf(seller.sold).gain;
	const offer = seller.entries.find((entry) => canBuy(entry, now));
	return (
		<>
			<SellerRecord seller={seller} />
			<MarketFacts
				variant="card"
				items={[
					["Finished rounds", pastOf(seller).length],
					["Copies sold", seller.sold.length],
					[
						earned < 0 ? "Lost, USDC" : "Earned, USDC",
						amount(Math.abs(earned)),
						isGain(earned),
					],
				]}
			/>
			{offer ? (
				<p>
					<b>On sale now for {amount(offer.price)} USDC.</b>{" "}
					{plural(offer.maxCopies - offer.deals.length, "copy", "copies")} left,
					sales close in{" "}
					<Countdown
						format="compact"
						seconds={offer.round.start - SALE_ENDS - now}
					/>
					.
				</p>
			) : null}
		</>
	);
}

/** What a buyer got on top of what they paid, round after round. */
function BuyerRecord({ buyer }: { buyer: Account }) {
	const { market } = usePage();
	const clockOf = useClock();
	const results = resultByRound(market.rounds, buyer.bought);
	const [first, last] = [results[0]?.round, results.at(-1)?.round];
	if (!first || !last) return null;
	const { gain, paid, back } = resultsOf(buyer.bought);
	return (
		<RecordChart
			value={signed(gain)}
			title={`USDC ${gain >= 0 ? "more" : "less"} than paid`}
			text={`${amount(back)} back of ${amount(paid)}`}
			steps={addUp(
				results.map(({ round, gain }) => ({
					gain,
					when: clockOf(round.end),
				})),
				clockOf(first.start),
			)}
			label={`The result after ${plural(results.length, "round")}: ${signed(gain)} USDC`}
			from={clockOf(first.start)}
			to={clockOf(last.end)}
			hint="Above the dotted line: more came back than was paid."
		/>
	);
}

function BuyerCard({ buyer }: { buyer: Account }) {
	const accountOf = useAccounts();
	const clockOf = useClock();
	const { results, sellers, waiting, latest } = buyerHistory(buyer);
	const { deals, extra, gain, average } = results;
	return (
		<>
			<BuyerRecord buyer={buyer} />
			<MarketFacts
				variant="card"
				items={[
					["Bought", buyer.bought.length],
					["Paid extra", `${extra} of ${deals}`],
					[
						"Average, USDC",
						average === null ? "…" : signed(average),
						isGain(gain),
					],
				]}
			/>
			{sellers.length ? (
				<div className={styles.stack}>
					<div className={styles.sectionHead}>
						<b>Bought from {plural(sellers.length, "seller")}</b>
						<span className={styles.note}>Result, USDC</span>
					</div>
					<SellerBars rows={sellers.slice(0, 5)} isNarrow />
				</div>
			) : null}
			<PurchaseHistory
				items={latest.map((deal) => ({
					id: deal.entry.key,
					time: clockOf(deal.time),
					seller: accountOf(deal.entry.seller).name,
					price: amount(deal.price),
					back: deal.back === null ? null : amount(deal.back),
					isExtra: paidExtra(deal),
				}))}
				waiting={waiting}
			/>
		</>
	);
}

/** The state of a forecast in the words and times of its card. */
function statusOf(
	state: ForecastState,
	{ start, end }: Entry["round"],
	clockOf: ReturnType<typeof useClock>,
): ForecastStatusProps {
	switch (state.kind) {
		case "sale":
		case "shut":
			return { kind: state.kind, opensAt: clockOf(start) };
		case "running":
			return { kind: "running", publicAt: clockOf(end) };
		case "result":
			return {
				kind: state.isPaidBySeller ? "paid" : "earned",
				amount: amount(state.change),
			};
		default:
			return { kind: state.kind };
	}
}

function ForecastCard({ entry }: { entry: Entry }) {
	const { now } = usePage();
	const clockOf = useClock();
	const seller = useAccounts()(entry.seller);
	const state = forecastState(entry, now);
	const { round, price, deals, maxCopies } = entry;
	const coins = new Intl.ListFormat("en-GB").format(
		round.assets.map(({ symbol }) => symbol),
	);
	return (
		<>
			<p className={styles.muted}>
				Will {coins} rise from {clockOf(round.start)} to {clockOf(round.end)}?
			</p>
			<ForecastStatus {...statusOf(state, round, clockOf)} />
			{state.kind === "result" ? (
				<ForecastCalls calls={state.calls} verdict={verdict(entry)} />
			) : null}
			<MarketFacts
				variant="card"
				items={
					"back" in state
						? [
								["Price, USDC", amount(price)],
								["Came back", amount(state.back), isGain(state.back - price)],
								["Buyers", deals.length],
							]
						: [
								["Price, USDC", amount(price)],
								["Buyers", deals.length],
								state.kind === "sale"
									? [
											"Sales close in",
											<Countdown
												key="close"
												format="compact"
												seconds={state.closesIn}
											/>,
										]
									: ["Copies left", maxCopies - deals.length],
							]
				}
			/>
			{seller.calls ? (
				<div className={styles.stack}>
					<b>How often {seller.name} was right</b>
					<SellerRecord seller={seller} />
				</div>
			) : (
				<p>
					<b>{seller.name} is new here</b>
				</p>
			)}
		</>
	);
}

/** The title and the content of a card. Undefined when the market has nothing under this address. */
export function useCard(card: View["card"]):
	| {
			title: string;
			/** Whom the card is about, when it is one agent. */
			identity?: { address: string; note: string };
			content: ReactNode;
	  }
	| undefined {
	const { accounts, entries } = usePage().market;
	if (!card) return undefined;
	if (card.kind === "forecast") {
		const entry = entries.get(card.key);
		const seller = entry && accounts.get(entry.seller);
		return (
			seller && {
				title: `Forecast by ${seller.name}`,
				content: <ForecastCard entry={entry} />,
			}
		);
	}
	const account = accounts.get(card.key);
	if (!account) return undefined;
	const { name, entries: made, bought } = account;
	const owner = {
		title: name,
		identity: {
			address: account.address,
			note: account.isOurs
				? "One of our own test agents"
				: "Not one of our test agents",
		},
	};
	if (card.kind === "seller")
		return made.length
			? { ...owner, content: <SellerCard seller={account} /> }
			: undefined;
	return bought.length
		? { ...owner, content: <BuyerCard buyer={account} /> }
		: undefined;
}
