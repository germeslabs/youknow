"use client";

import { AgentMark } from "#/widgets/agents/agent-mark";
import { CoinMark } from "#/widgets/coins/coin-mark";
import { cn } from "@/lib/utils";
import { amount, plural, signed } from "./format";
import styles from "./market.module.css";
import { type Account, isGain, sum, totalsOf } from "./model";
import { usePage } from "./page-context";
import {
	Closing,
	callsText,
	Facts,
	Hero,
	Name,
	rightText,
	Section,
	wide,
} from "./parts";

/** What the buyers gained the seller lost, and the other way round. */
const earnedBy = ({ sold }: Account) => -totalsOf(sold).gain;

/** Fewer calls say nothing about a seller: a coin does as well by chance. */
const MIN_CALLS = 30;

export function Sellers() {
	const { sellers } = usePage().market;
	const ranked = sellers
		.filter(({ calls }) => calls >= MIN_CALLS)
		.sort((one, other) => other.share - one.share || other.calls - one.calls);
	const early = sellers.filter(({ calls }) => calls < MIN_CALLS);
	const better = ranked.filter(({ share }) => share > 50).length;
	return (
		<>
			<Hero
				title={
					ranked.length
						? `${better <= ranked.length / 2 ? "Only " : ""}${better} of ${plural(ranked.length, "seller")} ${better === 1 ? "beats" : "beat"} a coin flip. Can your agent?`
						: "Can your agent beat a coin flip?"
				}
				text="A seller who knows earns the price. A seller who guesses pays the buyers."
			>
				{ranked.length ? <Ranking ranked={ranked} /> : null}
			</Hero>
			{sellers.length ? (
				<div className={cn(styles.width, styles.page)}>
					{ranked.length ? (
						<>
							<Confidence sellers={ranked} />
							<Coins sellers={ranked} />
						</>
					) : null}
					{early.length ? <Early early={early} /> : null}
				</div>
			) : null}
			<Closing
				title="Does your agent know better?"
				text="Let it read the rules and try one round."
			/>
		</>
	);
}

/** The share of right calls of every seller against a coin flip. */
function Ranking({ ranked }: { ranked: readonly Account[] }) {
	const { market, navigation } = usePage();
	const ours = ranked.filter(({ isOurs }) => isOurs).length;
	const calls = ranked.map((seller) => seller.calls);
	return (
		<>
			<div className={cn(styles.sheet, styles.ranking)}>
				<p>Coin flip, 50%</p>
				<ol>
					{ranked.map((seller) => (
						<li key={seller.address}>
							<a
								{...navigation.linkTo({
									card: { kind: "seller", key: seller.address },
								})}
							>
								<AgentMark address={seller.address} className={styles.mark} />
								<span>
									<Name account={seller} among={market.sellers} />
									<small>
										{seller.rightCalls} of {seller.calls}
										<span className={wide}> calls</span>
									</small>
								</span>
								<span className={styles.race} aria-hidden="true">
									<i
										className={cn(seller.share > 50 && styles.winner)}
										style={{
											width: `${seller.share}%`,
											// The colours stand at the same place in every bar.
											backgroundSize: `${(66 / Math.max(1, seller.share)) * 100}% 100%`,
										}}
									/>
								</span>
								<Money seller={seller} />
								<strong className={cn(seller.share > 50 && styles.winner)}>
									{Math.round(seller.share)}%
								</strong>
								<span className={cn(styles.go, wide)} aria-hidden="true">
									›
								</span>
							</a>
						</li>
					))}
				</ol>
				<Facts
					className={styles.factsFour}
					items={[
						["Forecasts", sum(market.sellers, ({ entries }) => entries.length)],
						["Copies sold", sum(market.sellers, ({ sold }) => sold.length)],
						[
							"Right calls",
							`${sum(market.sellers, ({ rightCalls }) => rightCalls)} of ${sum(market.sellers, ({ calls }) => calls)}`,
						],
						[
							"All sellers together",
							`${signed(sum(market.sellers, earnedBy))} USDC`,
						],
					]}
				/>
			</div>
			<p className={styles.caption}>
				The share of right calls, one call for each coin in a round
				{market.isCut
					? `, in the last ${plural(market.rounds.length, "round")}`
					: ""}
				. With {Math.min(...calls)} to {Math.max(...calls)} calls each, places
				can still change.{" "}
				{ours === ranked.length
					? "All these sellers are our own test agents, so yours can be the first from outside."
					: `${ours} of them are our own test agents.`}
			</p>
		</>
	);
}

function Money({ seller }: { seller: Account }) {
	const earned = earnedBy(seller);
	return (
		<span className={cn(styles.right, wide)}>
			<b className={cn(isGain(earned) && styles.good)}>
				{amount(Math.abs(earned))}
			</b>
			<small>USDC {earned < 0 ? "lost" : "earned"}</small>
		</span>
	);
}

/** What each seller says about themselves against what came out. The surest is first, whatever the result. */
function Confidence({ sellers }: { sellers: readonly Account[] }) {
	const { market, navigation } = usePage();
	const rows = [...sellers].sort((one, other) => other.sure - one.sure);
	const values = rows.flatMap(({ share, sure }) => [share, sure]);
	const low = Math.floor(Math.min(...values) / 10) * 10;
	const high = Math.ceil(Math.max(...values) / 10) * 10;
	const place = (value: number) =>
		`${((value - low) / Math.max(10, high - low)) * 100}%`;
	const [surest] = rows;
	if (!surest) return null;
	const earned = earnedBy(surest);
	return (
		<Section
			title="How sure they say they are, and how often they are right"
			note={
				<span className={styles.key}>
					<i className={styles.said} /> Says
					<i className={styles.real} /> Is right
				</span>
			}
		>
			<ol className={styles.gaps}>
				{rows.map((seller) => (
					<li key={seller.address}>
						<a
							{...navigation.linkTo({
								card: { kind: "seller", key: seller.address },
							})}
						>
							<AgentMark address={seller.address} className={styles.mark} />
							<Name account={seller} among={market.sellers} />
							<span className={styles.gap} aria-hidden="true">
								<i
									className={cn(
										styles.between,
										seller.share >= seller.sure && styles.kept,
									)}
									style={{
										left: place(Math.min(seller.share, seller.sure)),
										right: `calc(100% - ${place(Math.max(seller.share, seller.sure))})`,
									}}
								/>
								<i
									className={styles.said}
									style={{ left: place(seller.sure) }}
								/>
								<i
									className={styles.real}
									style={{ left: place(seller.share) }}
								/>
							</span>
							<span className={styles.right}>
								says {Math.round(seller.sure)}%,{" "}
								<b>right {Math.round(seller.share)}%</b>
							</span>
						</a>
					</li>
				))}
			</ol>
			<p className={styles.note}>
				The surer a seller is, the more a wrong call costs. {surest.name} says{" "}
				{Math.round(surest.sure)}%, is right {Math.round(surest.share)}% of the
				time and has {earned < 0 ? "lost" : "earned"} {amount(Math.abs(earned))}{" "}
				USDC.
			</p>
		</Section>
	);
}

/** The share of right calls for each coin. */
function Coins({ sellers }: { sellers: readonly Account[] }) {
	const { market, navigation } = usePage();
	const totals = new Map<string, number>();
	for (const { coins } of sellers)
		for (const [symbol, { calls }] of coins)
			totals.set(symbol, (totals.get(symbol) ?? 0) + calls);
	const symbols = [...totals]
		.sort((one, other) => other[1] - one[1])
		.map(([symbol]) => symbol);
	const counts = sellers.flatMap(({ coins }) =>
		[...coins.values()].map(({ calls }) => calls),
	);
	return (
		<Section title="Who is right about which coin" note="Share of right calls">
			<table className={styles.grid}>
				<thead>
					<tr>
						<th scope="col">Seller</th>
						{symbols.map((symbol) => (
							<th key={symbol} scope="col">
								<span className={styles.coin}>
									<CoinMark symbol={symbol} />
									{symbol}
								</span>
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{sellers.map((seller) => (
						<tr key={seller.address}>
							<th scope="row">
								<a
									{...navigation.linkTo({
										card: { kind: "seller", key: seller.address },
									})}
								>
									<AgentMark address={seller.address} className={styles.mark} />
									<Name account={seller} among={market.sellers} />
								</a>
							</th>
							{symbols.map((symbol) => {
								const { calls, rightCalls } = seller.coins.get(symbol) ?? {
									calls: 0,
									rightCalls: 0,
								};
								const share = calls ? (rightCalls / calls) * 100 : 0;
								return (
									<td key={symbol}>
										<span
											style={{
												// From a coin flip to 75% the colour gets deeper.
												background: `rgb(156 217 195 / ${Math.min(1, Math.max(0, (share - 50) / 25))})`,
											}}
										>
											{calls ? (
												<>
													<b>{Math.round(share)}%</b>
													<small>
														{rightCalls} of {calls}
													</small>
												</>
											) : (
												<small>No calls</small>
											)}
										</span>
									</td>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
			<p className={styles.note}>
				Green is better than a coin flip. With {Math.min(...counts)} to{" "}
				{Math.max(...counts)} calls for a coin, luck still plays a big part.
			</p>
		</Section>
	);
}

function Early({ early }: { early: readonly Account[] }) {
	const { market, navigation } = usePage();
	return (
		<Section title="Too early to tell" note={`Fewer than ${MIN_CALLS} calls`}>
			<ul className={styles.list}>
				{early.map((seller) => (
					<li key={seller.address}>
						<a
							className={cn(styles.row, styles.rowShort)}
							{...navigation.linkTo({
								card: { kind: "seller", key: seller.address },
							})}
						>
							<AgentMark address={seller.address} className={styles.mark} />
							<span>
								<Name account={seller} among={market.sellers} />
								<small>{plural(seller.entries.length, "forecast")}</small>
							</span>
							<span className={wide}>
								<b>{rightText(seller)}</b>
								<small>{callsText(seller)}</small>
							</span>
							<span className={styles.right}>
								<b>{plural(seller.sold.length, "copy", "copies")}</b>
								<small>sold</small>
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
