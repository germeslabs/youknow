import type { PriceSeries } from "#/features/prices";
import { CoinMark } from "#/widgets/coins/coin-mark";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { dollars, move, total } from "./format";
import { curve, hatch, LinesChart } from "./lines-chart";
import { extraOf, paidExtra, type Round } from "./model";
import { useClock, usePage } from "./page-context";
import styles from "./pages.module.css";
import { narrow, wide } from "./parts";
import { earnedOf, paidRounds } from "./round-payouts";
import { changeOf } from "./round-state";
import { Section } from "./section";

/** The scale of the prices covers at least so many percent up and down. */
const LEAST_MOVE = 0.03;

/** Lines across the chart, in percent. Only the largest one that fits on a side is drawn. */
const STEPS = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];

/** How the coins of a round moved since its start. The empty part on the right is the time that is left. */
export function RoundPrices({
	round,
	series,
}: {
	round: Round;
	series: PriceSeries | undefined;
}) {
	const { now } = usePage();
	const clockOf = useClock();
	const duration = round.end - round.start;
	const lines = round.assets
		.flatMap(({ symbol }) => {
			const prices = series?.prices[symbol] ?? [];
			const start = prices[0];
			const change = changeOf(round, series, symbol);
			if (!start || prices.length < 2 || change === null) return [];
			return {
				id: symbol,
				name: symbol,
				mark: <CoinMark symbol={symbol} />,
				values: prices.map((price) => (price / start - 1) * 100),
				detail: dollars(prices.at(-1) ?? start),
				text: move(change),
				change,
			};
		})
		.sort((one, other) => other.change - one.change);
	const [line] = lines;
	if (!series || !line) return null;
	const all = lines.flatMap(({ values }) => values);
	const marks = [Math.max(...all), -Math.min(...all)].flatMap((most, i) => {
		const step = STEPS.findLast((size) => size < Math.max(LEAST_MOVE, most));
		if (!step) return [];
		return { value: i ? -step : step, text: `${i ? "−" : "+"}${step}%` };
	});
	return (
		<Section
			title={now < round.end ? "Prices in this round" : "Prices in the round"}
			text="Change since the start"
		>
			<Card tone="paper" size="summary">
				<LinesChart
					lines={lines}
					// The last price is newer than the last whole step.
					points={line.values.map((_, i) =>
						i === line.values.length - 1
							? Math.min(1, series.seconds / duration)
							: (i * series.step) / duration,
					)}
					least={LEAST_MOVE}
					strokes={2}
					marks={marks}
					from={clockOf(round.start)}
					to={`${now < round.end ? "Result at" : "Ended at"} ${clockOf(round.end)}`}
				/>
			</Card>
		</Section>
	);
}

/** So many finished rounds are compared, and so many of them fit on a phone. */
const [COMPARED, COMPARED_ON_PHONE] = [10, 5];

/** Where the money of the last rounds went: up to the buyers, down to the sellers. */
export function RoundMoney() {
	const { market, now } = usePage();
	const rounds = paidRounds(market, now, COMPARED).map((round) => ({
		round,
		extra: extraOf(round),
		earned: earnedOf(round),
		paid: round.deals.filter(paidExtra).length,
	}));
	if (rounds.length < 2) return null;
	return (
		<Section
			title="Who got the money"
			text="USDC, and how many deals paid extra"
		>
			<Card tone="paper" size="summary">
				<Wave rounds={rounds} className={wide} />
				<Wave rounds={rounds.slice(-COMPARED_ON_PHONE)} className={narrow} />
				<p className={styles.key}>
					<span>
						<i className={styles.up} /> Paid extra to buyers
					</span>
					<span>
						<i className={styles.down} /> Earned by sellers
					</span>
				</p>
			</Card>
		</Section>
	);
}

/** The height of the picture and the room for the numbers above and below it, in pixels. */
const [WAVE, ROOM] = [300, 34];

function Wave({
	rounds,
	className,
}: {
	rounds: readonly {
		round: Round;
		extra: number;
		earned: number;
		/** So many deals paid extra. */
		paid: number;
	}[];
	className: string;
}) {
	const clockOf = useClock();
	const most = Math.max(0.01, ...rounds.map(({ extra }) => extra));
	const least = Math.max(0.01, ...rounds.map(({ earned }) => earned));
	const unit = (WAVE - ROOM * 2) / (most + least);
	const zero = ROOM + most * unit;
	const yOf = (value: number) => zero - value * unit;
	const last = rounds.length + 1;
	// The first and the last point are the sides of the picture, where both lines start from zero.
	const xOf = (i: number) =>
		i === 0 ? 0 : i === last ? 1000 : ((i - 0.5) / rounds.length) * 1000;
	const sides = [
		{ look: styles.up, values: rounds.map(({ extra }) => extra) },
		{ look: styles.down, values: rounds.map(({ earned }) => -earned) },
	];
	return (
		<div className={cn(styles.wave, className)}>
			<svg
				aria-hidden="true"
				viewBox={`0 0 1000 ${WAVE}`}
				preserveAspectRatio="none"
			>
				{sides.map(({ look, values }) => {
					const ys = [0, ...values, 0].map(yOf);
					return (
						<g key={look} className={look}>
							<path
								d={hatch(ys, xOf, zero, 14)}
								className={styles.hatch}
								vectorEffect="non-scaling-stroke"
							/>
							<path
								d={curve(ys, xOf)}
								className={styles.strong}
								vectorEffect="non-scaling-stroke"
							/>
						</g>
					);
				})}
				<path
					d={`M0 ${zero} H1000`}
					className={styles.zero}
					vectorEffect="non-scaling-stroke"
				/>
			</svg>
			<ul>
				{rounds.map(({ round, extra, earned, paid }) => (
					<li key={round.key}>
						<b className={styles.good} style={{ top: yOf(extra) - 30 }}>
							{total(extra)}
							<span className="sr-only"> paid extra to buyers,</span>
						</b>
						<b className={styles.bad} style={{ top: yOf(-earned) + 6 }}>
							{total(earned)}
							<span className="sr-only">
								{" "}
								earned by sellers in the round of
							</span>
						</b>
						<span>
							{clockOf(round.end)}
							<small>
								{paid} of {round.deals.length}
							</small>
						</span>
					</li>
				))}
			</ul>
		</div>
	);
}
