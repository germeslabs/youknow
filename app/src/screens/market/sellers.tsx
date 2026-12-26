"use client";

import { useMemo } from "react";
import { MarketFacts } from "#/features/rounds";
import { AgentIdentity, AgentName } from "#/widgets/agents/agent-identity";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { CoinMark } from "#/widgets/coins/coin-mark";
import { MarketHero } from "#/widgets/market/market-hero";
import { pageWidth } from "#/widgets/market/page-width";
import { Card } from "@/components/ui/card";
import { DisplayText } from "@/components/ui/display-text";
import { DataListRow, List } from "@/components/ui/list";
import { cn } from "@/lib/utils";
import { balance, count, plural } from "./format";
import market from "./market.module.css";
import {
	type Account,
	hasOutside,
	isTooSure,
	lastCalls,
	sureOf,
	totalsOf,
} from "./model";
import { usePage } from "./page-context";
import { callsText, narrow, rightText, wide } from "./parts";
import { Earnings, Honesty } from "./seller-charts";
import { Braid, SellerPlate } from "./seller-engravings";
import { Marked } from "./seller-marked";
import { useMore } from "./seller-more";
import { Section } from "./seller-section";
import styles from "./sellers.module.css";

/** What the buyers gained the seller lost, and the other way round. */
const earnedBy = ({ sold }: Account) => -totalsOf(sold).gain;

/** Fewer calls say nothing about a seller: a coin does as well by chance. */
const MIN_CALLS = 30;
/** So many rounds show how a seller does lately. */
const LAST = 10;

/** The best sellers first, and apart from them those with too few calls to compare. */
const rank = (sellers: readonly Account[]) => ({
	ranked: sellers
		.filter(({ calls }) => calls >= MIN_CALLS)
		.sort((one, other) => other.share - one.share || other.calls - one.calls),
	early: sellers.filter(({ calls }) => calls < MIN_CALLS),
});

/** Our own agents trade here too, and numbers that count them must say so: docs/specs/backend.md. */
function oursText(sellers: readonly Account[]) {
	const ours = sellers.filter(({ isOurs }) => isOurs).length;
	return ours === sellers.length
		? "For now all sellers are our own test agents."
		: `${count(ours)} of ${plural(sellers.length, "seller")} are our own test agents.`;
}

export function Sellers() {
	const { sellers, rounds, isCut } = usePage().market;
	const { ranked, early } = useMemo(() => rank(sellers), [sellers]);
	const better = ranked.filter(({ share }) => share > 50).length;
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
							<Earnings sellers={ranked} />
							<Honesty sellers={ranked} />
						</>
					) : null}
					{early.length ? <Early early={early} /> : null}
				</div>
			) : null}
			<div className="bg-field">
				<Braid />
				<footer className="border-t border-ink/30 text-sm">
					<p className={cn(pageWidth, "py-6")}>
						Base Sepolia test network. All payments use test USDC.
						{sellers.length ? ` ${oursText(sellers)}` : ""}
						{isCut
							? ` The numbers cover the last ${plural(rounds.length, "round")}.`
							: ""}
					</p>
				</footer>
			</div>
		</>
	);
}

/** The seller who was right most often, with the mark as large as on a note. */
function Best({ seller }: { seller: Account }) {
	const { linkTo } = usePage().navigation;
	const earned = earnedBy(seller);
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
						[
							"Rounds called",
							count(lastCalls(seller, Number.POSITIVE_INFINITY).length),
						],
					]}
				/>
			</div>
			<div>
				<p>{earned <= -0.005 ? "Lost" : "Earned"}</p>
				<DisplayText size="summary" className="my-2 block">
					{earned <= -0.005 ? (-earned).toFixed(2) : balance(earned)}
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

/** How every seller did: the last rounds, each coin, and all calls together. */
function Ranking({ ranked }: { ranked: readonly Account[] }) {
	const { market: data, navigation } = usePage();
	const { shown, more } = useMore(ranked);
	const totals = new Map<string, number>();
	for (const { coins } of ranked)
		for (const [symbol, { calls }] of coins)
			totals.set(symbol, (totals.get(symbol) ?? 0) + calls);
	const symbols = [...totals]
		.sort((one, other) => other[1] - one[1])
		.map(([symbol]) => symbol);
	return (
		<>
			{ranked[0] ? <Best seller={ranked[0]} /> : null}
			<Card tone="paper" size="summary" className={styles.gridSheet}>
				<table className={styles.grid}>
					<caption className="sr-only">
						The share of right calls of each seller
					</caption>
					<thead>
						<tr>
							<th scope="col">Seller</th>
							<th scope="col" className={styles.right}>
								Right
							</th>
							<th scope="col" className={cn(styles.right, wide)}>
								Says
							</th>
							<th scope="col" className={wide}>
								Last {LAST} rounds
							</th>
							{symbols.map((symbol) => (
								<th key={symbol} scope="col">
									<span className={styles.coin}>
										<CoinMark symbol={symbol} />
										{symbol}
									</span>
								</th>
							))}
							<th scope="col" className={cn(styles.right, wide)}>
								USDC
							</th>
						</tr>
					</thead>
					<tbody>
						{shown.map((seller) => (
							<tr key={seller.address}>
								<th scope="row">
									<a
										{...navigation.linkTo({
											card: { kind: "seller", key: seller.address },
										})}
									>
										<AgentIdentity
											address={seller.address}
											name={seller.name}
											isMarked={seller.isOurs && hasOutside(data.sellers)}
											detail={<Form seller={seller} className={narrow} />}
											className="gap-3.5"
											markClassName={cn("size-[38px]", wide)}
										/>
									</a>
								</th>
								<td className={styles.right}>
									<strong className={cn(seller.share > 50 && styles.winner)}>
										{Math.round(seller.share)}%
									</strong>
								</td>
								<td className={cn(styles.right, wide)}>
									<Says seller={seller} />
								</td>
								<td className={wide}>
									<Form seller={seller} />
								</td>
								{symbols.map((symbol) => (
									<td key={symbol}>
										<Coin {...seller.coins.get(symbol)} />
									</td>
								))}
								<td className={cn(styles.right, wide)}>
									<Money seller={seller} />
								</td>
							</tr>
						))}
					</tbody>
				</table>
				<p className={styles.key}>
					<span>
						<i className={styles.allRight} /> All coins right
					</span>
					<span>
						<i className={styles.someRight} /> Some right
					</span>
					<span>
						<i className={styles.noneRight} /> All wrong
					</span>
				</p>
				{more}
			</Card>
		</>
	);
}

/** How the last rounds with a call went, as one bar that nobody has to count. */
function Form({ seller, className }: { seller: Account; className?: string }) {
	const rounds = lastCalls(seller, LAST);
	const all = rounds.filter(
		({ calls, rightCalls }) => rightCalls === calls,
	).length;
	const none = rounds.filter(({ rightCalls }) => rightCalls === 0).length;
	const parts = [
		{ name: "all right", count: all, look: styles.allRight },
		{
			name: "partly right",
			count: rounds.length - all - none,
			look: styles.someRight,
		},
		{ name: "all wrong", count: none, look: styles.noneRight },
	];
	return (
		<span
			role="img"
			aria-label={`Last ${plural(rounds.length, "round")}: ${parts.map(({ name, count }) => `${count} ${name}`).join(", ")}`}
			className={cn(styles.form, className)}
		>
			{parts.map(({ name, count, look }) =>
				count ? (
					<i key={name} className={look} style={{ flexGrow: count }}>
						{count}
					</i>
				) : null,
			)}
		</span>
	);
}

/** How sure the seller was, next to how often that was right. */
function Says({ seller }: { seller: Account }) {
	const sure = sureOf(seller);
	return (
		<span className={isTooSure(seller, sure) ? styles.bad : styles.muted}>
			{Math.round(sure)}%
		</span>
	);
}

function Coin({
	calls = 0,
	rightCalls = 0,
}: Partial<Record<"calls" | "rightCalls", number>>) {
	if (calls === 0)
		return (
			<>
				<span aria-hidden="true">…</span>
				<span className="sr-only">No calls</span>
			</>
		);
	const share = Math.round((rightCalls / calls) * 100);
	return <Marked value={(share - 50) / 15}>{share}%</Marked>;
}

/** An amount that prints as 0.00 is neither good nor bad. */
const toneOf = (value: number) =>
	Math.abs(value) < 0.005 ? undefined : value > 0 ? styles.good : styles.bad;

function Money({ seller }: { seller: Account }) {
	const earned = earnedBy(seller);
	return <b className={toneOf(earned)}>{balance(earned)}</b>;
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
