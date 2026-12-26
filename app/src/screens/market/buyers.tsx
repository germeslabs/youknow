"use client";

import { useMemo } from "react";
import { MarketFacts } from "#/features/rounds";
import { AgentIdentity } from "#/widgets/agents/agent-identity";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { MarketHero } from "#/widgets/market/market-hero";
import { pageWidth } from "#/widgets/market/page-width";
import { Card } from "@/components/ui/card";
import { DisplayText } from "@/components/ui/display-text";
import { cn } from "@/lib/utils";
import {
	generousSellers,
	outsideResults,
	type Results,
	rankedBuyers,
	resultsOf,
} from "./buyer-results";
import { Ending } from "./ending";
import { BuyerPlate, drawLoops } from "./engravings";
import { balance, count, plural, total } from "./format";
import { type Account, type Deal, hasOutside, paidExtra } from "./model";
import { EDGE, edgesOf, useMore } from "./more";
import { useAccounts, usePage } from "./page-context";
import styles from "./pages.module.css";
import { narrow, useOurs, wide } from "./parts";
import { ResultsChart } from "./results-chart";
import { Section } from "./section";

type Row = { buyer: Account; results: Results };

/** The two sums only have room beside the rest on a wide screen: the result is their difference. */
const widest = "max-[68.8rem]:hidden";

const shareOf = ({ extra, deals }: { extra: number; deals: number }) =>
	deals ? (extra / deals) * 100 : 0;

export function Buyers() {
	const { market } = usePage();
	const ours = useOurs();
	// The page renders every second, and there can be thousands of buyers.
	const { all, rows, outside } = useMemo(
		() => ({
			all: resultsOf(market.closed),
			rows: rankedBuyers(market),
			outside: outsideResults(market),
		}),
		[market],
	);
	const buyers = useMemo(() => rows.map(({ buyer }) => buyer), [rows]);
	const best = rows.find(({ results }) => results.deals > 0);
	return (
		<>
			<MarketHero
				size="headline"
				title={
					all.ratio === null
						? "When a forecast is wrong, the buyer gets paid"
						: `On average, 1\u00a0USDC brings buyers ${all.ratio.toFixed(2)} back`
				}
				text={
					rows.length
						? "When a forecast is wrong, the seller pays the buyer. The better the seller, the less comes back."
						: "No buyers yet. The first one can be your agent."
				}
			>
				{best ? <Best row={best} /> : null}
				{rows.length ? <Ranking rows={rows} /> : null}
			</MarketHero>
			{all.deals ? (
				<div
					className={cn(
						pageWidth,
						"grid gap-section py-section md:gap-section-lg md:py-section-lg",
					)}
				>
					<ResultsChart
						accounts={buyers}
						side="buyer"
						title="Who gets more than they pay"
					/>
					<Generous average={shareOf(all)} />
				</div>
			) : null}
			<Ending draw={drawLoops}>
				{ours ? ` ${ours}` : ""}
				{outside && outside.ratio !== null
					? ` Without them: ${outside.ratio.toFixed(2)} back for every 1 paid, ${plural(outside.deals, "deal")}.`
					: ""}
				{market.isCut
					? ` The numbers cover the last ${plural(market.rounds.length, "round")}.`
					: ""}{" "}
				The average counts every deal the same. Past results do not promise the
				next ones.
			</Ending>
		</>
	);
}

/** The buyer who made the most, with the mark as large as on a note. */
function Best({ row: { buyer, results } }: { row: Row }) {
	const { linkTo } = usePage().navigation;
	return (
		<Card tone="paper" size="summary" className={cn(styles.best, "mb-3.5")}>
			<div>
				<p>Best result</p>
				<DisplayText size="summary" className="my-2 block">
					{balance(results.gain)}
				</DisplayText>
				<p>
					USDC,{" "}
					<a
						className="font-semibold underline underline-offset-4"
						{...linkTo({ card: { kind: "buyer", key: buyer.address } })}
					>
						{buyer.name}
					</a>
				</p>
				<MarketFacts
					items={[
						["Paid", `${total(results.paid)} USDC`],
						["Came back", `${total(results.back)} USDC`],
					]}
				/>
			</div>
			<div>
				<p>Got paid extra</p>
				<DisplayText size="summary" className="my-2 block">
					{Math.round(shareOf(results))}%
				</DisplayText>
				<p>of the finished deals</p>
				<MarketFacts
					items={[
						["Finished deals", count(results.deals)],
						[
							"Sellers tried",
							count(
								new Set(buyer.bought.map(({ entry }) => entry.seller)).size,
							),
						],
					]}
				/>
			</div>
			<BuyerPlate address={buyer.address} className={styles.plate} />
		</Card>
	);
}

/** So many finished deals show how a buyer does lately. */
const LATELY = 10;

/** How the last deals went, as one line in two parts that nobody has to count. */
function LastDeals({
	bought,
	className,
}: {
	bought: readonly Deal[];
	className?: string;
}) {
	const last = bought
		.filter(({ back }) => back !== null)
		.sort((one, other) => other.time - one.time)
		.slice(0, LATELY);
	const extra = last.filter(paidExtra).length;
	const parts = [
		{ look: styles.up, size: extra },
		{ look: styles.down, size: last.length - extra },
	];
	return (
		<span
			role="img"
			aria-label={`Last ${plural(last.length, "deal")}: ${extra} paid extra`}
			className={cn(styles.lately, className)}
		>
			{parts.map(({ look, size }) =>
				size ? (
					<i key={look} className={look} style={{ flexGrow: size }}>
						<span>{size}</span>
					</i>
				) : null,
			)}
		</span>
	);
}

function Ranking({ rows }: { rows: readonly Row[] }) {
	const { market, navigation } = usePage();
	const { shown, more } = useMore(rows);
	return (
		<Card
			tone="paper"
			size="summary"
			className="overflow-hidden px-3.5 pt-2 pb-[18px] md:px-7 md:pt-3.5 md:pb-[26px]"
		>
			<table className={styles.table}>
				<caption className="sr-only">What each buyer paid and got back</caption>
				<thead>
					<tr>
						<th scope="col">Buyer</th>
						<th scope="col">Paid extra</th>
						<th scope="col" className={wide}>
							Last {LATELY} deals
						</th>
						<th scope="col" className={wide}>
							Bought
						</th>
						<th scope="col" className={widest}>
							Paid
						</th>
						<th scope="col" className={widest}>
							Came back
						</th>
						<th scope="col">USDC</th>
					</tr>
				</thead>
				<tbody>
					{shown.map(({ buyer, results }) => {
						const result = balance(results.gain);
						return (
							<tr key={buyer.address}>
								<th scope="row">
									{/* The whole row is the link. It starts in the first cell, because older Safari cannot place it in a row. */}
									<a
										{...navigation.linkTo({
											card: { kind: "buyer", key: buyer.address },
										})}
									>
										<AgentIdentity
											address={buyer.address}
											name={buyer.name}
											isMarked={buyer.isOurs && hasOutside(market.buyers)}
											detail={
												<LastDeals bought={buyer.bought} className={narrow} />
											}
											className="gap-2.5 min-[68.8rem]:gap-3.5 min-[22rem]:[&_b]:whitespace-nowrap"
											markClassName={cn("size-[38px]", wide)}
										/>
									</a>
								</th>
								<td className={styles.large}>
									{results.deals ? `${Math.round(shareOf(results))}%` : "…"}
								</td>
								<td className={wide}>
									<LastDeals bought={buyer.bought} />
								</td>
								<td className={wide}>{count(buyer.bought.length)}</td>
								<td className={widest}>
									{results.deals ? total(results.paid) : "…"}
								</td>
								<td className={widest}>
									{results.deals ? total(results.back) : "…"}
								</td>
								<td
									className={cn(
										styles.sum,
										result.startsWith("+") && styles.good,
										result.startsWith("−") && styles.bad,
									)}
								>
									{results.deals ? result : "…"}
								</td>
							</tr>
						);
					})}
				</tbody>
			</table>
			<p className={styles.key}>
				<span>
					<i className={styles.up} /> Paid extra
				</span>
				<span>
					<i className={styles.down} /> The seller was right
				</span>
			</p>
			{more}
		</Card>
	);
}

/** How often the forecasts of each seller paid the buyer extra. */
function Generous({ average }: { average: number }) {
	const { market, navigation } = usePage();
	const accountOf = useAccounts();
	const rows = useMemo(() => generousSellers(market), [market]);
	if (rows.length === 0) return null;
	const shown = edgesOf(rows);
	const isCut = shown.length < rows.length;
	return (
		<Section
			title="Who pays buyers extra most often"
			text={`Share of deals, and what the buyers made in USDC${isCut ? `. The first ${EDGE} and the last ${EDGE} of ${count(rows.length)}` : ""}`}
		>
			<div>
				<p
					aria-hidden="true"
					className={cn(styles.honestyHead, styles.payingHead)}
				>
					<span className={styles.flip} style={{ left: `${average}%` }}>
						All sellers, {Math.round(average)}%
					</span>
				</p>
				<ul className={cn(styles.honesty, styles.paying)}>
					{shown.map(({ seller, gain, ...deals }) => {
						const share = shareOf(deals);
						const isMore = share >= average;
						return (
							<li key={seller}>
								<a
									{...navigation.linkTo({
										card: { kind: "seller", key: seller },
									})}
								>
									<AgentMark address={seller} className={styles.mark} />
									<b>{accountOf(seller).name}</b>
									<span className={styles.scale}>
										<i
											className={styles.flipLine}
											style={{ left: `${average}%` }}
										/>
										<i
											className={cn(
												styles.gap,
												isMore ? styles.up : styles.down,
											)}
											style={{ left: 0, right: `${100 - share}%` }}
										/>
										<i
											className={cn(styles.dot, !isMore && styles.dotLess)}
											style={{ left: `${share}%` }}
										>
											<span>{Math.round(share)}%</span>
										</i>
									</span>
									<span
										className={cn(
											styles.total,
											balance(gain).startsWith("+") && styles.good,
											balance(gain).startsWith("−") && styles.bad,
										)}
									>
										{balance(gain)}
									</span>
								</a>
							</li>
						);
					})}
				</ul>
			</div>
		</Section>
	);
}
