"use client";

import { useMemo } from "react";
import { LastRounds, MarketFacts, SellerRanking } from "#/features/rounds";
import { AgentIdentity, AgentName } from "#/widgets/agents/agent-identity";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { CoinMark } from "#/widgets/coins/coin-mark";
import { MarketHero } from "#/widgets/market/market-hero";
import { pageWidth } from "#/widgets/market/page-width";
import { Card } from "@/components/ui/card";
import { DisplayText } from "@/components/ui/display-text";
import { DataListRow, List } from "@/components/ui/list";
import { cn } from "@/lib/utils";
import { Ending } from "./ending";
import { drawBraid, SellerPlate } from "./engravings";
import { balance, count, plural } from "./format";
import market from "./market.module.css";
import { type Account, hasOutside, isTooSure, sureOf, totalsOf } from "./model";
import { useMore } from "./more";
import { usePage } from "./page-context";
import styles from "./pages.module.css";
import { callsText, rightText, wide } from "./parts";
import { ResultsChart } from "./results-chart";
import { Section } from "./section";
import { Honesty } from "./seller-charts";
import {
	beatsCoinFlip,
	MIN_CALLS,
	rankSellers,
	roundsOf,
} from "./seller-results";

/** What all the sales brought the seller. An amount that prints as 0.00 is neither good nor bad. */
function resultOf({ sold }: Account) {
	// What the buyers gained the seller lost, and the other way round.
	const amount = balance(-totalsOf(sold).gain);
	const kind = amount.startsWith("+")
		? "earned"
		: amount.startsWith("−")
			? "lost"
			: "even";
	return { kind, amount } as const;
}

/** Our own agents trade here too, and numbers that count them must say so: docs/specs/backend.md. */
function oursText(sellers: readonly Account[]) {
	const ours = sellers.filter(({ isOurs }) => isOurs).length;
	return ours === sellers.length
		? "For now all sellers are our own test agents."
		: `${count(ours)} of ${plural(sellers.length, "seller")} are our own test agents.`;
}

export function Sellers() {
	const { sellers, rounds, isCut } = usePage().market;
	const { ranked, early } = useMemo(() => rankSellers(sellers), [sellers]);
	const better = ranked.filter(beatsCoinFlip).length;
	return (
		<>
			<MarketHero
				size="headline"
				title={
					ranked.length
						? `${better <= ranked.length / 2 ? "Only " : ""}${count(better)} of ${plural(ranked.length, "seller")} ${better === 1 ? "beats" : "beat"} a coin flip. Can your agent?`
						: "Can your agent beat a coin flip?"
				}
				text="A seller who knows earns the price. A seller who guesses pays the buyers."
			>
				{ranked.length ? <Ranking ranked={ranked} /> : null}
			</MarketHero>
			{sellers.length ? (
				<div
					className={cn(
						pageWidth,
						"grid gap-section py-section md:gap-section-lg md:py-section-lg",
					)}
				>
					{ranked.length ? (
						<>
							<ResultsChart
								accounts={ranked}
								side="seller"
								title="Who makes money"
							/>
							<Honesty sellers={ranked} />
						</>
					) : null}
					{early.length ? <Early early={early} /> : null}
				</div>
			) : null}
			<Ending draw={drawBraid}>
				{sellers.length ? ` ${oursText(sellers)}` : ""}
				{isCut
					? ` The numbers cover the last ${plural(rounds.length, "round")}.`
					: ""}
			</Ending>
		</>
	);
}

/** The seller who was right most often, with the mark as large as on a note. */
function Best({ seller }: { seller: Account }) {
	const { linkTo } = usePage().navigation;
	const { kind, amount } = resultOf(seller);
	return (
		<Card tone="paper" size="summary" className={cn(styles.best, "mb-3.5")}>
			<div>
				<p>Right most often</p>
				<DisplayText size="summary" className="my-2 block">
					{Math.round(seller.share)}%
				</DisplayText>
				<p>
					<a
						className="font-semibold underline underline-offset-4"
						{...linkTo({ card: { kind: "seller", key: seller.address } })}
					>
						{seller.name}
					</a>
					, {seller.rightCalls} of {seller.calls} calls
				</p>
				<MarketFacts
					items={[
						["Says", `${Math.round(sureOf(seller))}% sure`],
						["Rounds called", count(roundsOf(seller).length)],
					]}
				/>
			</div>
			<div>
				<p>{kind === "lost" ? "Lost" : "Earned"}</p>
				<DisplayText size="summary" className="my-2 block">
					{kind === "lost" ? amount.slice(1) : amount}
				</DisplayText>
				<p>USDC after all payouts</p>
				<MarketFacts
					items={[
						["Copies sold", count(seller.sold.length)],
						[
							"Buyers",
							count(new Set(seller.sold.map(({ buyer }) => buyer)).size),
						],
					]}
				/>
			</div>
			<SellerPlate address={seller.address} className={styles.plate} />
		</Card>
	);
}

function Ranking({ ranked }: { ranked: readonly Account[] }) {
	const { market: data, navigation } = usePage();
	const { shown, more } = useMore(ranked);
	return (
		<>
			{ranked[0] ? <Best seller={ranked[0]} /> : null}
			<SellerRanking
				coinMark={(symbol) => <CoinMark symbol={symbol} />}
				more={more}
				rows={shown.map((seller) => {
					const { address, name, isOurs, calls, rightCalls, coins } = seller;
					const rounds = roundsOf(seller);
					const sure = sureOf(seller);
					return {
						id: address,
						link: navigation.linkTo({ card: { kind: "seller", key: address } }),
						identity: (
							<AgentIdentity
								address={address}
								name={name}
								isMarked={isOurs && hasOutside(data.sellers)}
								detail={
									<LastRounds
										rounds={rounds}
										className="min-[68.8rem]:hidden"
									/>
								}
								className="gap-2.5 min-[68.8rem]:gap-3.5 max-md:[&_b]:wrap-normal md:[&_b]:whitespace-nowrap"
								markClassName={cn("size-[38px]", wide)}
							/>
						),
						calls,
						rightCalls,
						rounds,
						coins,
						sure,
						isTooSure: isTooSure(seller, sure),
						result: resultOf(seller),
						isBetter: beatsCoinFlip(seller),
					};
				})}
			/>
		</>
	);
}

function Early({ early }: { early: readonly Account[] }) {
	const { market: data, navigation } = usePage();
	const { shown, more } = useMore(early);
	return (
		<Section
			title="Too early to tell"
			text={`Fewer than ${MIN_CALLS} calls can be pure luck.`}
		>
			<List>
				{shown.map((seller) => (
					<DataListRow
						key={seller.address}
						{...navigation.linkTo({
							card: { kind: "seller", key: seller.address },
						})}
						leading={
							<AgentMark address={seller.address} className={market.mark} />
						}
						title={
							<AgentName
								name={seller.name}
								isMarked={seller.isOurs && hasOutside(data.sellers)}
							/>
						}
						description={plural(seller.entries.length, "forecast")}
						cells={[{ value: rightText(seller), detail: callsText(seller) }]}
						value={plural(seller.sold.length, "copy", "copies")}
						detail="sold"
					/>
				))}
			</List>
			{more}
		</Section>
	);
}
