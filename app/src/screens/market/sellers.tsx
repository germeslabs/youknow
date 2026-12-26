"use client";

import { cn } from "@/lib/utils";
import { plural } from "./format";
import styles from "./market.module.css";
import type { Account } from "./model";
import { usePage } from "./page-context";
import {
	Closing,
	callsText,
	Hero,
	Mark,
	Name,
	rightText,
	Section,
	wide,
} from "./parts";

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
			{early.length ? (
				<div className={cn(styles.width, styles.page)}>
					<Early early={early} />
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
								<Mark address={seller.address} />
								<Name account={seller} among={market.sellers} />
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
							<Mark address={seller.address} />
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
