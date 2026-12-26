"use client";

import { type ReactNode, useMemo } from "react";
import { Countdown } from "@/components/ui/countdown";
import { cn } from "@/lib/utils";
import { resultByRound } from "./buyers";
import { addUp, drawRecord } from "./charts";
import { amount, plural, signed } from "./format";
import { LineChart } from "./line-chart";
import styles from "./market.module.css";
import {
	type Account,
	bySeller,
	callsOf,
	canBuy,
	type Entry,
	entryStage,
	isGain,
	paidExtra,
	pastOf,
	SALE_ENDS,
	sum,
	totalsOf,
} from "./model";
import { useAccounts, useClock, usePage } from "./page-context";
import { Mark, SellerBars, verdict } from "./parts";
import type { View } from "./view";

type Fact = readonly [name: string, value: ReactNode, isGood?: boolean];

function CardFacts({ items }: { items: readonly Fact[] }) {
	return (
		<dl className={styles.cardFacts}>
			{items.map(([name, value, isGood]) => (
				<div key={name}>
					<dt>{name}</dt>
					<dd className={cn(isGood && styles.good)}>{value}</dd>
				</div>
			))}
		</dl>
	);
}

function Owner({ account }: { account: Account }) {
	return (
		<p className={styles.owner}>
			<Mark address={account.address} />
			<span className={styles.muted}>
				{account.isOurs
					? "One of our own test agents"
					: "Not one of our test agents"}
			</span>
		</p>
	);
}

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
			<Owner account={seller} />
			<SellerRecord seller={seller} />
			<CardFacts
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
	const closed = buyer.bought.filter(({ back }) => back !== null);
	const results = resultByRound(market.rounds, new Set(closed));
	const [first, last] = [results[0]?.round, results.at(-1)?.round];
	if (!first || !last) return null;
	const { gain } = totalsOf(closed);
	return (
		<RecordChart
			value={signed(gain)}
			title={`USDC ${gain >= 0 ? "more" : "less"} than paid`}
			text={`${amount(sum(closed, ({ back }) => back ?? 0))} back of ${amount(sum(closed, ({ price }) => price))}`}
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
	const newest = [...buyer.bought].sort((one, other) => other.time - one.time);
	const closed = newest.filter(({ back }) => back !== null);
	const { deals, extra, gain } = totalsOf(closed);
	const sellers = bySeller(closed).sort(
		(one, other) => other.deals - one.deals || other.gain - one.gain,
	);
	const waiting = newest.length - closed.length;
	return (
		<>
			<Owner account={buyer} />
			<BuyerRecord buyer={buyer} />
			<CardFacts
				items={[
					["Bought", newest.length],
					["Paid extra", `${extra} of ${deals}`],
					[
						"Average, USDC",
						deals ? signed(gain / deals) : "…",
						deals > 0 && isGain(gain),
					],
				]}
			/>
			{sellers.length ? (
				<div className={styles.stack}>
					<div className={styles.sectionHead}>
						<b>Bought from {plural(sellers.length, "seller")}</b>
						<span className={styles.note}>Result, USDC</span>
					</div>
					<SellerBars rows={sellers.slice(0, 5)} />
				</div>
			) : null}
			<div className={styles.stack}>
				<b>
					{closed.length
						? `Last finished purchases${waiting ? `, ${waiting} more ${waiting === 1 ? "is" : "are"} waiting` : ""}`
						: "Purchases"}
				</b>
				<ul className={styles.purchases}>
					{(closed.length ? closed : newest).slice(0, 3).map((deal) => (
						<li key={deal.entry.key}>
							<span className={styles.muted}>{clockOf(deal.time)}</span>
							<span>from {accountOf(deal.entry.seller).name}</span>
							<span>
								{deal.back === null ? (
									`${amount(deal.price)} paid, not finished`
								) : (
									<>
										<b className={cn(paidExtra(deal) && styles.good)}>
											{amount(deal.back)} back
										</b>{" "}
										of {amount(deal.price)}
									</>
								)}
							</span>
						</li>
					))}
				</ul>
			</div>
		</>
	);
}

/** A single decorative path, shared across renders as the round clock ticks. */
const payoutLines = Array.from(
	{ length: 27 },
	(_, i) =>
		`M-2 ${68 + i * 3.1} C70 ${130 + i * 1.2} 112 ${-42 + i * 5.8} 170 ${9 + i * 2.8} S236 ${28 - i * 3} 255 ${-35 - i * 3}`,
).join(" ");

function SellerPayment({ value }: { value: number }) {
	return (
		<div className={styles.payout}>
			<svg aria-hidden="true" viewBox="0 0 230 110" preserveAspectRatio="none">
				<path d={payoutLines} fill="none" stroke="#459e88" strokeWidth="0.78" />
			</svg>
			<div>The seller paid</div>
			<div className={styles.payoutLine}>
				<strong>{amount(value)}</strong> <span>USDC</span> per copy
			</div>
		</div>
	);
}

/** What the seller says stays hidden until it is public. */
function ForecastOutcome({ entry, isPaid }: { entry: Entry; isPaid: boolean }) {
	const { now } = usePage();
	const clockOf = useClock();
	const { round, price, probs, score } = entry;
	const panel = (title: string, text: string) => (
		<div className={cn(styles.panel, isPaid && styles.panelPaid)}>
			<b>{title}</b>
			<span>{text}</span>
		</div>
	);
	switch (entryStage(entry, now)) {
		case "sale":
			return panel("Sealed", `Buyers read it at ${clockOf(round.start)}`);
		case "shut":
			return panel("Sealed", `Opens for buyers at ${clockOf(round.start)}`);
		case "run":
			return panel("Sealed", `Public after ${clockOf(round.end)}`);
		case "wait":
			return panel("Time is up", "Counting the result");
		case "void":
			return panel("Cancelled", "The buyers got their money back");
		case "done": {
			if (!probs) return panel("Never opened", "So the buyers were paid");
			const change = Math.abs(price * (score ?? 0));
			return isGain(-(score ?? 0)) ? (
				<SellerPayment value={change} />
			) : (
				panel("The seller earned", `${amount(change)} USDC a copy`)
			);
		}
	}
}

function ForecastCard({ entry }: { entry: Entry }) {
	const { now } = usePage();
	const clockOf = useClock();
	const seller = useAccounts()(entry.seller);
	const stage = entryStage(entry, now);
	const { round, price, probs, score, deals, maxCopies } = entry;
	const isOver = stage === "done" || stage === "void";
	const back = stage === "done" ? price * (1 - (score ?? 0)) : price;
	const isPaid = isGain(back - price);
	const coins = new Intl.ListFormat("en-GB").format(
		round.assets.map(({ symbol }) => symbol),
	);
	const calls = callsOf(entry);
	return (
		<>
			<p className={styles.muted}>
				Will {coins} rise from {clockOf(round.start)} to {clockOf(round.end)}?
			</p>
			<ForecastOutcome entry={entry} isPaid={isPaid} />
			{stage === "done" && probs ? (
				<ul className={styles.calls}>
					{round.assets.map(({ symbol }, i) => {
						const chance = probs[i] ?? 50;
						const right = calls[i] ?? null;
						return (
							<li key={symbol} className={cn(right && styles.rightCall)}>
								<b>
									{symbol} {chance > 50 ? "↑" : chance < 50 ? "↓" : ""}
								</b>
								<span>{Math.round(Math.max(chance, 100 - chance))}% sure</span>
								<small
									className={cn(
										right === null
											? styles.muted
											: right
												? styles.good
												: styles.bad,
									)}
								>
									{right === null ? "No side" : right ? "✓ right" : "✕ wrong"}
								</small>
							</li>
						);
					})}
				</ul>
			) : null}
			{stage === "done" && probs ? (
				<p className={styles.note}>{verdict(entry)}</p>
			) : null}
			<CardFacts
				items={
					isOver
						? [
								["Price, USDC", amount(price)],
								["Came back", amount(back), isPaid],
								["Buyers", deals.length],
							]
						: [
								["Price, USDC", amount(price)],
								["Buyers", deals.length],
								stage === "sale"
									? [
											"Sales close in",
											<Countdown
												key="close"
												format="compact"
												seconds={round.start - SALE_ENDS - now}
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
export function useCard(
	card: View["card"],
): { title: string; content: ReactNode } | undefined {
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
	if (card.kind === "seller")
		return made.length
			? { title: name, content: <SellerCard seller={account} /> }
			: undefined;
	return bought.length
		? { title: name, content: <BuyerCard buyer={account} /> }
		: undefined;
}
