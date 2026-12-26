"use client";

import { useMemo, useState } from "react";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { balance, count, plural } from "./format";
import {
	type Account,
	type Deal,
	isTooSure,
	shareByRound,
	sureOf,
} from "./model";
import { useClock, usePage } from "./page-context";
import { EDGE, edgesOf } from "./seller-more";
import { Section } from "./seller-section";
import styles from "./sellers.module.css";

/** So many rounds show how the money goes lately. */
const ROUNDS = 24;
/** The height of the chart and of a name beside it, in pixels. */
const [HEIGHT, LABEL] = [380, 30];

/** The names stand as close to the ends of their lines as they can without covering each other. */
function spread(ends: readonly number[]): number[] {
	const places: number[] = [];
	for (const [i, end] of ends.entries())
		places.push(Math.max(end, (places[i - 1] ?? -LABEL / 2) + LABEL));
	let limit = HEIGHT - LABEL / 2;
	for (let i = places.length - 1; i >= 0; i--) {
		places[i] = Math.min(places[i] ?? 0, limit);
		limit = (places[i] ?? 0) - LABEL;
	}
	return places;
}

/** The money of the sellers over the last rounds, added up round after round. */
function earningsOf(sellers: readonly Account[], closed: readonly Deal[]) {
	const rounds = [...new Set(closed.map(({ entry }) => entry.round))]
		.sort((one, other) => one.end - other.end)
		.slice(-ROUNDS);
	const placeInTime = new Map(rounds.map((round, i) => [round, i + 1]));
	const lines = edgesOf(
		sellers
			.map((seller) => {
				const values = Array.from({ length: rounds.length + 1 }, () => 0);
				for (const { entry, gain } of seller.sold) {
					const i = placeInTime.get(entry.round);
					// What the buyers gained the seller lost, and the other way round.
					if (i !== undefined) values[i] = (values[i] ?? 0) - gain;
				}
				let value = 0;
				for (const [i, change] of values.entries()) {
					value += change;
					values[i] = value;
				}
				return { seller, values, end: value };
			})
			.sort((one, other) => other.end - one.end),
	);
	return { rounds, lines };
}

export function Earnings({ sellers }: { sellers: readonly Account[] }) {
	const { market, navigation } = usePage();
	const clockOf = useClock();
	const [chosen, setChosen] = useState<string>();
	// The page renders every second, and there can be thousands of sellers.
	const { rounds, lines } = useMemo(
		() => earningsOf(sellers, market.closed),
		[sellers, market.closed],
	);
	const [first, last] = [rounds[0], rounds.at(-1)];
	if (!first || !last || rounds.length < 2) return null;
	const isCut = lines.length < sellers.length;
	const all = lines.flatMap(({ values }) => values);
	const [top, bottom] = [Math.max(...all), Math.min(...all)];
	const padding = 14;
	const yOf = (value: number) =>
		padding + ((top - value) / (top - bottom || 1)) * (HEIGHT - padding * 2);
	const xOf = (i: number) => (i / rounds.length) * 1000;
	const zero = yOf(0);
	const places = spread(lines.map(({ end }) => yOf(end)));
	return (
		<Section
			title="Who makes money"
			text={`USDC won and lost in the last ${plural(rounds.length, "round")}. Above zero the seller earns, below it the seller pays the buyers.${isCut ? ` These are the ${EDGE} best and the ${EDGE} worst of ${count(sellers.length)}.` : ""}`}
		>
			<Card tone="paper" size="summary">
				<div className={styles.earnings} style={{ height: HEIGHT }}>
					<div className="relative">
						<svg
							aria-hidden="true"
							className="absolute inset-0 size-full overflow-visible"
							viewBox={`0 0 1000 ${HEIGHT}`}
							preserveAspectRatio="none"
						>
							<path
								d={`M0 ${zero.toFixed(1)} H1000`}
								className={styles.zero}
								vectorEffect="non-scaling-stroke"
							/>
							{lines.map(({ seller, values, end }, i) => {
								const isEdge = i === 0 || i === lines.length - 1;
								const isShown = chosen ? chosen === seller.address : isEdge;
								return (
									<g
										key={seller.address}
										className={cn(
											end >= 0 ? styles.up : styles.down,
											chosen && !isShown && styles.faded,
										)}
									>
										{isShown ? (
											<path
												d={hatch(values.map(yOf), xOf, zero)}
												className={styles.hatch}
												vectorEffect="non-scaling-stroke"
											/>
										) : null}
										<path
											d={curve(values.map(yOf), xOf)}
											className={cn(isShown && styles.strong)}
											vectorEffect="non-scaling-stroke"
										/>
									</g>
								);
							})}
						</svg>
					</div>
					<svg
						aria-hidden="true"
						className={styles.leaders}
						viewBox={`0 0 100 ${HEIGHT}`}
						preserveAspectRatio="none"
					>
						{lines.map(({ seller, end }, i) => (
							<path
								key={seller.address}
								d={`M0 ${yOf(end).toFixed(1)} C50 ${yOf(end).toFixed(1)} 50 ${places[i]?.toFixed(1)} 100 ${places[i]?.toFixed(1)}`}
								className={end >= 0 ? styles.up : styles.down}
								vectorEffect="non-scaling-stroke"
							/>
						))}
					</svg>
					<ul>
						{lines.map(({ seller, end }, i) => {
							const { href, onClick } = navigation.linkTo({
								card: { kind: "seller", key: seller.address },
							});
							return (
								<li key={seller.address} style={{ top: places[i] }}>
									<a
										href={href}
										onClick={onClick}
										onPointerEnter={() => setChosen(seller.address)}
										onPointerLeave={() => setChosen(undefined)}
										onFocus={() => setChosen(seller.address)}
										onBlur={() => setChosen(undefined)}
									>
										<AgentMark
											address={seller.address}
											className="size-6 max-md:hidden"
										/>
										<span>{seller.name}</span>
										<b className={end >= 0 ? styles.good : styles.bad}>
											{balance(end)}
										</b>
									</a>
								</li>
							);
						})}
					</ul>
				</div>
				<p className={styles.earningsAxis}>
					<span>{clockOf(first.start)}</span>
					<span>{clockOf(last.end)}</span>
				</p>
			</Card>
		</Section>
	);
}

/** A line that leaves every point level, so it never goes beyond the points. */
function curve(ys: readonly number[], xOf: (i: number) => number) {
	return ys
		.map((y, i) => {
			if (i === 0) return `M0 ${y.toFixed(1)}`;
			const middle = ((xOf(i - 1) + xOf(i)) / 2).toFixed(1);
			return `C${middle} ${ys[i - 1]?.toFixed(1)} ${middle} ${y.toFixed(1)} ${xOf(i).toFixed(1)} ${y.toFixed(1)}`;
		})
		.join(" ");
}

/** Thin strokes from zero to that line, as on the picture of a wrong forecast on the start page. */
function hatch(
	ys: readonly number[],
	xOf: (i: number) => number,
	zero: number,
	strokes = 6,
) {
	return ys
		.slice(1)
		.flatMap((y, i) =>
			Array.from({ length: strokes }, (_, k) => {
				const t = (k + 1) / strokes;
				const from = ys[i] ?? y;
				const x =
					xOf(i) + (xOf(i + 1) - xOf(i)) * (1.5 * t - 1.5 * t * t + t ** 3);
				const at = from + (y - from) * (3 * t * t - 2 * t ** 3);
				return `M${x.toFixed(1)} ${zero.toFixed(1)} V${at.toFixed(1)}`;
			}),
		)
		.join(" ");
}

/** After fewer calls the share jumps between 0 and 100%. */
const ENOUGH = 10;
const PROGRESS_HEIGHT = 150;

/** How the share of right calls of one seller moved from round to round, against a coin flip. */
export function Progress({ seller }: { seller: Account }) {
	const shares = shareByRound(seller, ENOUGH);
	const last = shares.at(-1);
	if (last === undefined || shares.length < 2) return null;
	const top = Math.max(...shares, 55);
	const bottom = Math.min(...shares, 45);
	const yOf = (share: number) =>
		8 + ((top - share) / (top - bottom)) * (PROGRESS_HEIGHT - 16);
	const xOf = (i: number) => (i / (shares.length - 1)) * 1000;
	const flip = yOf(50);
	return (
		<div className={cn(styles.progress, last > 50 ? styles.up : styles.down)}>
			<p>
				Right calls so far, round by round
				<span className="sr-only">
					: from {Math.round(shares[0] ?? 0)}% to {Math.round(last)}%
				</span>
			</p>
			<div style={{ height: PROGRESS_HEIGHT }}>
				<svg
					aria-hidden="true"
					className="absolute inset-0 size-full"
					viewBox={`0 0 1000 ${PROGRESS_HEIGHT}`}
					preserveAspectRatio="none"
				>
					<path
						d={hatch(shares.map(yOf), xOf, flip, 3)}
						className={styles.hatch}
						vectorEffect="non-scaling-stroke"
					/>
					<path
						d={`M0 ${flip.toFixed(1)} H1000`}
						className={styles.coinFlip}
						vectorEffect="non-scaling-stroke"
					/>
					<path
						d={curve(shares.map(yOf), xOf)}
						className={styles.strong}
						vectorEffect="non-scaling-stroke"
					/>
				</svg>
				<i style={{ top: yOf(last) }} />
				<span aria-hidden="true" style={{ top: flip }}>
					Coin flip,
					<br />
					50%
				</span>
			</div>
		</div>
	);
}

/** The scale of the shares, in percent. It grows when a seller on the chart does not fit. */
const [FROM, TO] = [30, 85];

/** The sellers from the one who promises least for what they know to the one who promises most. */
const byGap = (sellers: readonly Account[]) =>
	sellers
		.map((seller) => ({ seller, sure: sureOf(seller) }))
		.sort(
			(one, other) =>
				one.sure - one.seller.share - (other.sure - other.seller.share),
		);

/** How sure every seller is, next to how often that seller is right. */
export function Honesty({ sellers }: { sellers: readonly Account[] }) {
	const { navigation } = usePage();
	const rows = useMemo(() => byGap(sellers), [sellers]);
	const over = rows.filter(({ seller, sure }) =>
		isTooSure(seller, sure),
	).length;
	const shown = edgesOf(rows);
	const from = Math.min(FROM, ...shown.map(({ seller }) => seller.share));
	const to = Math.max(TO, ...shown.map(({ seller }) => seller.share));
	const placeOf = (share: number) => `${((share - from) / (to - from)) * 100}%`;
	return (
		<Section
			title="Do they know as much as they say?"
			text={`${count(over)} of ${count(rows.length)} promise far too much. An honest seller says 60% and is right in 60%.${shown.length < rows.length ? ` These are the ${EDGE} who promise least for what they know and the ${EDGE} who promise most.` : ""}`}
		>
			<div>
				<p aria-hidden="true" className={styles.honestyHead}>
					<span className={styles.flip} style={{ left: placeOf(50) }}>
						Coin flip, 50%
					</span>
				</p>
				<ul className={styles.honesty}>
					{shown.map(({ seller, sure }) => {
						const [right, says] = [Math.round(seller.share), Math.round(sure)];
						const isOver = says > right;
						return (
							<li key={seller.address}>
								<a
									{...navigation.linkTo({
										card: { kind: "seller", key: seller.address },
									})}
								>
									<AgentMark address={seller.address} className={styles.mark} />
									<b>{seller.name}</b>
									<span aria-hidden="true" className={styles.scale}>
										<i
											className={styles.flipLine}
											style={{ left: placeOf(50) }}
										/>
										<i
											className={cn(
												styles.gap,
												isOver ? styles.down : styles.up,
											)}
											style={{
												left: placeOf(Math.min(right, says)),
												right: `calc(100% - ${placeOf(Math.max(right, says))})`,
											}}
										/>
										<i className={styles.dot} style={{ left: placeOf(right) }}>
											<span className={cn(!isOver && styles.after)}>
												{right}%
											</span>
										</i>
										<i className={styles.ring} style={{ left: placeOf(says) }}>
											<span className={cn(isOver && styles.after)}>
												{says}%
											</span>
										</i>
									</span>
									<span className="sr-only">
										right in {right}%, says {says}%
									</span>
								</a>
							</li>
						);
					})}
				</ul>
				<p className={styles.key}>
					<span>
						<i className={styles.keyDot} /> Was right
					</span>
					<span>
						<i className={styles.keyRing} /> Said it was sure
					</span>
				</p>
			</div>
		</Section>
	);
}
