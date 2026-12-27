"use client";

import type { ReactNode } from "react";
import {
	ForecastCalls,
	ForecastStatus,
	type ForecastStatusProps,
	MarketFacts,
	PurchaseHistory,
	RecordChart,
	SellerCard,
	SellerPerformanceChart,
} from "#/features/rounds";
import { Countdown } from "@/components/ui/countdown";
import { buyerHistory, resultByRound, resultsOf } from "./buyer-results";
import { addUp } from "./charts";
import { type ForecastState, forecastState } from "./forecast-state";
import { amount, plural, signed } from "./format";
import styles from "./market.module.css";
import {
	type Account,
	canBuy,
	type Entry,
	isGain,
	paidExtra,
	pastOf,
	SALE_ENDS,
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
					<SellerBars rows={sellers.slice(0, 5)} />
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
	const { now, market } = usePage();
	const clockOf = useClock();
	const seller = useAccounts()(entry.seller);
	const known = forecastState(entry, now);
	const state =
		known.kind === "sale" && market.isBehind
			? ({ kind: "shut" } as const)
			: known;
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
