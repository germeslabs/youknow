import { useMemo } from "react";
import { CoinMark } from "#/widgets/coins/coin-mark";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { count, move } from "./format";
import { callsOf, type Market, type Round } from "./model";
import { useClock, usePage } from "./page-context";
import styles from "./pages.module.css";
import { changeOf } from "./round-state";
import { Section } from "./section";

/** The contract takes chances from 20 to 80%: docs/specs/contract.md. */
const [LEAST, MOST] = [20, 80];
const HEIGHT = 130;
/** One forecast spreads over so many percent to both sides, so that single ones make a line together. */
const WIDTH = 3.5;

/** The last finished round whose forecasts are public. */
const openedRound = ({ rounds }: Market): Round | undefined =>
	rounds
		.filter(
			({ isVoided, isSettled, entries }) =>
				!isVoided &&
				isSettled &&
				entries.some(({ probs, score }) => probs && score !== null),
		)
		.sort((one, other) => one.end - other.end)
		.at(-1);

/** What was said about each coin of the round, and how it ended. */
const coinsOf = (round: Round) =>
	round.assets.map(({ symbol, up }, index) => {
		const calls = round.entries.flatMap((entry) => callsOf(entry)[index] ?? []);
		return {
			symbol,
			up,
			chances: round.entries.flatMap(({ probs }) => probs?.[index] ?? []),
			calls: calls.length,
			right: calls.filter(Boolean).length,
			change: changeOf(round, undefined, symbol),
		};
	});

/** What all the sellers said about each coin of the last round, and which side was right. */
export function ForecastSpread() {
	const { market } = usePage();
	const clockOf = useClock();
	// The page renders every second, and a round can have many forecasts.
	const round = useMemo(() => openedRound(market), [market]);
	const coins = useMemo(() => (round ? coinsOf(round) : []), [round]);
	if (!round) return null;
	return (
		<Section
			title="Who saw it coming"
			text={`The blue side was right. Round of ${clockOf(round.end)}`}
		>
			<div className={styles.spread}>
				{coins.map(({ symbol, up, chances, calls, right, change }) => (
					<Card key={symbol} tone="paper" size="summary">
						<p className={styles.spreadHead}>
							<CoinMark symbol={symbol} className="size-6" />
							<b>{symbol}</b>
							<span>
								{up === null
									? ""
									: up
										? "rose"
										: change
											? "fell"
											: "did not move"}
								{change === null ? "" : ` ${move(change)}`}
							</span>
						</p>
						<p className={styles.spreadCount}>
							<b>
								{count(right)} of {count(calls)}
							</b>{" "}
							{calls === 1 ? "seller" : "sellers"} right
						</p>
						<Spread chances={chances} up={up} />
					</Card>
				))}
			</div>
		</Section>
	);
}

/** How many forecasts are around each percent of the scale. */
const heightsOf = (chances: readonly number[]) =>
	Array.from({ length: MOST - LEAST + 1 }, (_, i) =>
		chances.reduce(
			(total, chance) =>
				total + Math.exp(-(((LEAST + i - chance) / WIDTH) ** 2) / 2),
			0,
		),
	);

function Spread({
	chances,
	up,
}: {
	chances: readonly number[];
	up: boolean | null;
}) {
	const heights = useMemo(() => heightsOf(chances), [chances]);
	const most = Math.max(1, ...heights);
	const xOf = (i: number) => (i / (MOST - LEAST)) * 600;
	const points = heights.map(
		(height, i) => [xOf(i), HEIGHT - (height / most) * (HEIGHT - 6)] as const,
	);
	const middle = 50 - LEAST;
	const sides = [
		{ side: "lower", part: points.slice(0, middle + 1), isRight: up === false },
		{ side: "higher", part: points.slice(middle), isRight: up === true },
	];
	return (
		<div aria-hidden="true" className={styles.spreadPlot}>
			<svg
				aria-hidden="true"
				viewBox={`0 0 600 ${HEIGHT}`}
				preserveAspectRatio="none"
			>
				{sides.map(({ side, part, isRight }) => (
					<g key={side} className={isRight ? styles.up : styles.down}>
						<path
							className={styles.hatch}
							vectorEffect="non-scaling-stroke"
							d={part
								.map(([x, y]) => `M${x} ${HEIGHT} V${y.toFixed(1)}`)
								.join(" ")}
						/>
						<path
							className={styles.strong}
							vectorEffect="non-scaling-stroke"
							d={`M${part.map(([x, y]) => `${x} ${y.toFixed(1)}`).join(" L")}`}
						/>
					</g>
				))}
				<path
					d={`M0 ${HEIGHT} H600`}
					className={styles.zero}
					vectorEffect="non-scaling-stroke"
				/>
			</svg>
			<p className={cn(styles.spreadAxis)}>
				<span>80% lower</span>
				<span>50/50</span>
				<span>80% higher</span>
			</p>
		</div>
	);
}
