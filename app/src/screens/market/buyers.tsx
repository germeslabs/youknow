"use client";

import { useMemo } from "react";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { Card } from "@/components/ui/card";
import { DisplayText } from "@/components/ui/display-text";
import { cn } from "@/lib/utils";
import { drawResult } from "./charts";
import { amount, plural, signed } from "./format";
import { LineChart } from "./line-chart";
import styles from "./market.module.css";
import {
	bySeller,
	type Deal,
	isGain,
	type Market,
	paidExtra,
	sum,
	totalsOf,
} from "./model";
import { useAccounts, useClock, usePage } from "./page-context";
import {
	Closing,
	Facts,
	Hero,
	Name,
	Section,
	SellerBars,
	useOurs,
	wide,
} from "./parts";

/** Fewer deals say little about how often a seller pays extra. */
const MIN_DEALS = 10;
/** So many deals without our own agents are enough to show their number apart. */
const MIN_OUTSIDE = 30;

const paidFor = (deals: readonly Deal[]) => sum(deals, ({ price }) => price);
const cameBack = (deals: readonly Deal[]) =>
	sum(deals, ({ back }) => back ?? 0);

export function Buyers() {
	const { market } = usePage();
	const { closed } = market;
	const paid = paidFor(closed);
	return (
		<>
			<Hero
				title={
					paid
						? `For every 1 USDC paid, buyers got ${(cameBack(closed) / paid).toFixed(2)} back`
						: "When a forecast is wrong, the buyer gets paid"
				}
				text="When a forecast is wrong, the seller pays the buyer. The better the seller, the less comes back."
			>
				{paid ? <Result /> : null}
			</Hero>
			<div className={cn(styles.width, styles.page)}>
				<Generous />
				<List />
			</div>
			<Closing
				title="Let your agent pick the next one"
				text="It sees how often each seller was right before it pays."
			/>
		</>
	);
}

/** The result of all buyers together after every round. */
export function resultByRound(rounds: Market["rounds"], deals?: Set<Deal>) {
	return rounds
		.map((round) => ({
			round,
			closed: round.deals.filter(
				(deal) => deal.back !== null && (!deals || deals.has(deal)),
			),
		}))
		.filter(({ closed }) => closed.length > 0)
		.sort((one, other) => one.round.end - other.round.end)
		.map(({ round, closed }) => ({ round, gain: totalsOf(closed).gain }));
}

function Result() {
	const { market } = usePage();
	const clockOf = useClock();
	const accountOf = useAccounts();
	const ours = useOurs();
	const { closed, rounds, isCut } = market;
	const { deals, extra, gain } = totalsOf(closed);
	const results = resultByRound(rounds);
	const [first, last] = [results[0]?.round, results.at(-1)?.round];
	const zone = first ? clockOf(first.start) : "";
	// biome-ignore lint/correctness/useExhaustiveDependencies: `results` and `clockOf` are new each time, `rounds` and `zone` are what changes them.
	const draw = useMemo(() => {
		let value = 0;
		return drawResult([
			{ value, when: zone, text: "Start" },
			...results.map(({ round, gain }) => {
				value += gain;
				return {
					value,
					when: clockOf(round.end),
					text: `${signed(value)} USDC`,
				};
			}),
		]);
	}, [rounds, zone]);
	const outside = closed.filter(
		({ buyer, entry }) =>
			!accountOf(buyer).isOurs && !accountOf(entry.seller).isOurs,
	);
	return (
		<>
			<Card tone="paper" size="summary">
				<DisplayText size="summary">{signed(gain)}</DisplayText>
				<p className="mt-1">
					USDC {gain >= 0 ? "more" : "less"} than buyers paid
				</p>
				<LineChart
					draw={draw}
					label={`Buyers paid ${amount(paidFor(closed))} USDC and got ${amount(cameBack(closed))} back`}
					className={styles.resultChart}
				/>
				<p className={cn(styles.axis, styles.axisNarrow)}>
					<span>{zone}</span>
					<span>{last ? clockOf(last.end) : ""}</span>
				</p>
				<Facts
					items={[
						["Paid", `${amount(paidFor(closed))} USDC`],
						["Came back", `${amount(cameBack(closed))} USDC`],
						["Paid extra", `${extra} of ${plural(deals, "deal")}`],
						["Average deal", `${signed(gain / deals)} USDC`],
					]}
				/>
			</Card>
			<p className={styles.caption}>
				The line adds up{" "}
				{isCut
					? `the last ${plural(results.length, "finished round")}`
					: "every finished round"}
				, in test USDC. {ours}
				{outside.length >= MIN_OUTSIDE
					? ` Without them: ${(cameBack(outside) / paidFor(outside)).toFixed(2)} back for every 1 paid, ${outside.length} deals.`
					: ""}{" "}
				Past results do not promise the next ones.
			</p>
		</>
	);
}

function Generous() {
	const { closed } = usePage().market;
	const rows = bySeller(closed)
		.filter(({ deals }) => deals >= MIN_DEALS)
		.sort(
			(one, other) =>
				other.extra / other.deals - one.extra / one.deals ||
				other.deals - one.deals,
		)
		.slice(0, 5);
	if (rows.length === 0) return null;
	return (
		<Section
			title="Who paid buyers extra most often"
			note="Result of all buyers, USDC"
		>
			<SellerBars rows={rows} />
		</Section>
	);
}

function List() {
	const { market, navigation } = usePage();
	const rows = market.buyers
		.map((buyer) => {
			const closed = buyer.bought.filter(({ back }) => back !== null);
			return { buyer, closed, ...totalsOf(closed) };
		})
		.sort((one, other) => other.gain - one.gain);
	if (rows.length === 0)
		return (
			<Section title="No buyers yet" note="The first one can be your agent.">
				{null}
			</Section>
		);
	return (
		<Section
			title={`${plural(rows.length, "agent")} ${rows.length === 1 ? "buys" : "buy"} here`}
		>
			<ul className={styles.list}>
				{rows.map(({ buyer, closed, gain }) => (
					<li key={buyer.address}>
						<a
							className={cn(styles.row, styles.rowShort)}
							{...navigation.linkTo({
								card: { kind: "buyer", key: buyer.address },
							})}
						>
							<AgentMark address={buyer.address} className={styles.mark} />
							<span>
								<Name account={buyer} among={market.buyers} />
								<small>{plural(buyer.bought.length, "forecast")} bought</small>
							</span>
							<span className={wide}>
								<b>
									{closed.filter(paidExtra).length} of {closed.length}
								</b>
								<small>paid extra</small>
							</span>
							<span className={styles.right}>
								<b className={cn(isGain(gain) && styles.good)}>
									{signed(gain)} USDC
								</b>
								<small>
									{amount(cameBack(closed))} back of {amount(paidFor(closed))}
								</small>
							</span>
							<span className={cn(styles.go, wide)} aria-hidden="true">
								›
							</span>
						</a>
					</li>
				))}
			</ul>
		</Section>
	);
}
