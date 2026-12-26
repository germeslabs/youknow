"use client";

import { useMemo } from "react";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { Card } from "@/components/ui/card";
import { DisplayText } from "@/components/ui/display-text";
import { LineChart } from "@/components/ui/line-chart";
import { DataListRow, List as Rows } from "@/components/ui/list";
import { cn } from "@/lib/utils";
import {
	generousSellers,
	outsideResults,
	rankedBuyers,
	resultByRound,
	resultsOf,
} from "./buyer-results";
import { addUp, drawResult } from "./charts";
import { amount, plural, signed } from "./format";
import styles from "./market.module.css";
import { isGain } from "./model";
import { useClock, usePage } from "./page-context";
import {
	Closing,
	Facts,
	Hero,
	Name,
	Section,
	SellerBars,
	useOurs,
} from "./parts";

export function Buyers() {
	const { market } = usePage();
	const { ratio } = resultsOf(market.closed);
	return (
		<>
			<Hero
				title={
					ratio === null
						? "When a forecast is wrong, the buyer gets paid"
						: `For every 1 USDC paid, buyers got ${ratio.toFixed(2)} back`
				}
				text="When a forecast is wrong, the seller pays the buyer. The better the seller, the less comes back."
			>
				{ratio === null ? null : <Result />}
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
function Result() {
	const { market } = usePage();
	const clockOf = useClock();
	const ours = useOurs();
	const { closed, rounds, isCut } = market;
	const { deals, extra, gain, paid, back, average } = resultsOf(closed);
	const outside = outsideResults(market);
	const results = resultByRound(rounds, closed);
	const [first, last] = [results[0]?.round, results.at(-1)?.round];
	const zone = first ? clockOf(first.start) : "";
	// biome-ignore lint/correctness/useExhaustiveDependencies: `results` and `clockOf` are new each time, `rounds` and `zone` are what changes them.
	const draw = useMemo(
		() =>
			drawResult(
				addUp(
					results.map(({ round, gain }) => ({
						gain,
						when: clockOf(round.end),
					})),
					zone,
				),
			),
		[rounds, zone],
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
					label={`Buyers paid ${amount(paid)} USDC and got ${amount(back)} back`}
					className={styles.resultChart}
				/>
				<p className={cn(styles.axis, styles.axisNarrow)}>
					<span>{zone}</span>
					<span>{last ? clockOf(last.end) : ""}</span>
				</p>
				<Facts
					items={[
						["Paid", `${amount(paid)} USDC`],
						["Came back", `${amount(back)} USDC`],
						["Paid extra", `${extra} of ${plural(deals, "deal")}`],
						["Average deal", `${signed(average ?? 0)} USDC`],
					]}
				/>
			</Card>
			<p className={styles.caption}>
				The line adds up{" "}
				{isCut
					? `the last ${plural(results.length, "finished round")}`
					: "every finished round"}
				, in test USDC. {ours}
				{outside && outside.ratio !== null
					? ` Without them: ${outside.ratio.toFixed(2)} back for every 1 paid, ${outside.deals} deals.`
					: ""}{" "}
				Past results do not promise the next ones.
			</p>
		</>
	);
}

function Generous() {
	const rows = generousSellers(usePage().market);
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
	const rows = rankedBuyers(market);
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
			<Rows>
				{rows.map(({ buyer, results }) => (
					<DataListRow
						key={buyer.address}
						{...navigation.linkTo({
							card: { kind: "buyer", key: buyer.address },
						})}
						leading={
							<AgentMark address={buyer.address} className={styles.mark} />
						}
						title={<Name account={buyer} among={market.buyers} />}
						description={`${plural(buyer.bought.length, "forecast")} bought`}
						cells={[
							{
								value: `${results.extra} of ${results.deals}`,
								detail: "paid extra",
							},
						]}
						value={
							<span className={cn(isGain(results.gain) && styles.good)}>
								{signed(results.gain)} USDC
							</span>
						}
						detail={`${amount(results.back)} back of ${amount(results.paid)}`}
					/>
				))}
			</Rows>
		</Section>
	);
}
