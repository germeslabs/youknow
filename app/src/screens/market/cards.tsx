"use client";

import type { ReactNode } from "react";
import {
	MarketFacts,
	RecordChart,
	SellerCard,
	SellerPerformanceChart,
} from "#/features/rounds";
import { Countdown } from "@/components/ui/countdown";
import { cn } from "@/lib/utils";
import { resultByRound } from "./buyers";
import { addUp } from "./charts";
import { amount, plural, signed } from "./format";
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
import { SellerBars, verdict } from "./parts";
import { recordOf, resultOf } from "./seller-results";
import type { View } from "./view";

function SellerProfile({ seller }: { seller: Account }) {
	const { now } = usePage();
	const clockOf = useClock();
	const offer = seller.entries.find((entry) => canBuy(entry, now));
	return (
		<SellerCard
			record={recordOf(seller, clockOf)}
			finishedRounds={pastOf(seller).length}
			copiesSold={seller.sold.length}
			result={resultOf(seller)}
			offer={
				offer && {
					price: amount(offer.price),
					copiesLeft: offer.maxCopies - offer.deals.length,
					closesIn: offer.round.start - SALE_ENDS - now,
				}
			}
		/>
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
			<BuyerRecord buyer={buyer} />
			<MarketFacts
				variant="card"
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
					<SellerBars rows={sellers.slice(0, 5)} isNarrow />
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
			<MarketFacts
				variant="card"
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
			<div className={styles.stack}>
				{seller.calls ? <b>How often {seller.name} was right</b> : null}
				<SellerPerformanceChart {...recordOf(seller, clockOf)} />
			</div>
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
			? { ...owner, content: <SellerProfile seller={account} /> }
			: undefined;
	return bought.length
		? { ...owner, content: <BuyerCard buyer={account} /> }
		: undefined;
}
