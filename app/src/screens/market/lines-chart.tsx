"use client";

import { type ReactNode, useState } from "react";
import { cn } from "@/lib/utils";
import styles from "./pages.module.css";
import { narrow, wide } from "./parts";

/** The height of the chart and of a name beside it, in pixels. */
const [HEIGHT, LABEL, PADDING] = [380, 30, 14];

export type ChartLine = {
	id: string;
	name: string;
	mark: ReactNode;
	/** Its height at every point of the chart. A line can end before the others. */
	values: readonly number[];
	/** Under the name. */
	detail?: string;
	/** The last value as text. */
	text: string;
	link?: { href: string; onClick?: React.MouseEventHandler };
};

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

/** Thin lines that start at zero: blue when they end above it, red below. Their names stand on the right. */
export function LinesChart({
	lines,
	points,
	from,
	to,
	least = 0,
	strokes = 6,
	marks = [],
}: {
	/** The highest end first. */
	lines: readonly ChartLine[];
	/** Where every point stands between the left side, 0, and the right side, 1. */
	points: readonly number[];
	/** The text under the left and the right side. */
	from: ReactNode;
	to: ReactNode;
	/** The scale never covers less than this on either side of zero, so a tiny move looks tiny. */
	least?: number;
	/** So many strokes hang between two points of a marked line. */
	strokes?: number;
	/** Values with a thin line across the chart. Those outside of the scale are left out. */
	marks?: readonly { value: number; text: string }[];
}) {
	const [chosen, setChosen] = useState<string>();
	const all = lines.flatMap(({ values }) => values);
	const [top, bottom] = [Math.max(least, ...all), Math.min(-least, ...all)];
	const yOf = (value: number) =>
		PADDING + ((top - value) / (top - bottom || 1)) * (HEIGHT - PADDING * 2);
	const xOf = (i: number) => (points[i] ?? 1) * 1000;
	const zero = yOf(0);
	const drawn = lines.map((line) => {
		const end = line.values.at(-1) ?? 0;
		return {
			...line,
			end,
			ys: line.values.map(yOf),
			// Where the line stops, when that is before the right side.
			stop: xOf(line.values.length - 1),
		};
	});
	const scale = marks.filter(({ value }) => value < top && value > bottom);
	const places = spread(drawn.map(({ end }) => yOf(end)));
	return (
		<div className={styles.earnings}>
			<div className={styles.plot}>
				<svg
					aria-hidden="true"
					className="absolute inset-0 size-full overflow-visible"
					viewBox={`0 0 1000 ${HEIGHT}`}
					preserveAspectRatio="none"
				>
					{scale.map(({ value }) => (
						<path
							key={value}
							d={`M0 ${yOf(value).toFixed(1)} H1000`}
							className={styles.scaleLine}
							vectorEffect="non-scaling-stroke"
						/>
					))}
					<path
						d={`M0 ${zero.toFixed(1)} H1000`}
						className={styles.zero}
						vectorEffect="non-scaling-stroke"
					/>
					{drawn.map(({ id, ys, end, stop }, i) => {
						const isEdge = i === 0 || i === lines.length - 1;
						const isShown = chosen ? chosen === id : isEdge;
						return (
							<g
								key={id}
								className={cn(
									end >= 0 ? styles.up : styles.down,
									chosen && !isShown && styles.faded,
								)}
							>
								{isShown ? (
									<>
										<path
											d={hatch(ys, xOf, zero, strokes)}
											className={cn(styles.hatch, wide)}
											vectorEffect="non-scaling-stroke"
										/>
										{/* On a phone so many strokes would run together. */}
										<path
											d={hatch(ys, xOf, zero, Math.ceil(strokes / 3))}
											className={cn(styles.hatch, narrow)}
											vectorEffect="non-scaling-stroke"
										/>
									</>
								) : null}
								<path
									d={curve(ys, xOf)}
									className={cn(isShown && styles.strong)}
									vectorEffect="non-scaling-stroke"
								/>
								{stop < 999 ? (
									<path
										d={`M${stop.toFixed(1)} ${yOf(end).toFixed(1)} H1000`}
										className={styles.rest}
										vectorEffect="non-scaling-stroke"
									/>
								) : null}
							</g>
						);
					})}
				</svg>
				{scale.map(({ value, text }) => (
					<small
						key={value}
						aria-hidden="true"
						className={styles.scaleText}
						style={{ top: `${(yOf(value) / HEIGHT) * 100}%` }}
					>
						{text}
					</small>
				))}
				{/* On a phone the names are below the chart, so the two marked lines have theirs here too. A scale would be under them. */}
				{drawn.map(({ id, name, end }, i) =>
					marks.length === 0 && (i === 0 || i === lines.length - 1) ? (
						<span
							key={id}
							aria-hidden="true"
							className={cn(
								narrow,
								end >= 0 ? styles.good : styles.bad,
								i === 0 ? styles.over : styles.under,
							)}
							style={{
								top: `${
									(besideEnds(
										drawn.map(({ ys }) => ys),
										i === 0,
									) /
										HEIGHT) *
									100
								}%`,
							}}
						>
							{name}
						</span>
					) : null,
				)}
				<p className={styles.earningsAxis}>
					<span>{from}</span>
					<span>{to}</span>
				</p>
			</div>
			<svg
				aria-hidden="true"
				className={styles.leaders}
				viewBox={`0 0 100 ${HEIGHT}`}
				preserveAspectRatio="none"
			>
				{drawn.map(({ id, end }, i) => (
					<path
						key={id}
						d={`M0 ${yOf(end).toFixed(1)} C50 ${yOf(end).toFixed(1)} 50 ${places[i]?.toFixed(1)} 100 ${places[i]?.toFixed(1)}`}
						className={end >= 0 ? styles.up : styles.down}
						vectorEffect="non-scaling-stroke"
					/>
				))}
			</svg>
			<ul>
				{drawn.map(({ id, name, detail, mark, text, link, end }, i) => {
					const content = (
						<>
							{mark}
							<span className={styles.lineName}>
								{name}
								{detail ? <small>{detail}</small> : null}
							</span>
							<b className={end >= 0 ? styles.good : styles.bad}>{text}</b>
						</>
					);
					return (
						<li key={id} style={{ top: places[i] }}>
							{link ? (
								<a
									href={link.href}
									onClick={link.onClick}
									onPointerEnter={() => setChosen(id)}
									onPointerLeave={() => setChosen(undefined)}
									onFocus={() => setChosen(id)}
									onBlur={() => setChosen(undefined)}
								>
									{content}
								</a>
							) : (
								<p>{content}</p>
							)}
						</li>
					);
				})}
			</ul>
		</div>
	);
}

/** Where a name has room at the right side: above the ends of all lines, or below them. */
const besideEnds = (lines: readonly (readonly number[])[], isAbove: boolean) =>
	(isAbove ? Math.min : Math.max)(
		...lines.flatMap((ys) => ys.slice(-Math.ceil(ys.length * 0.4))),
	);

/** A line that leaves every point level, so it never goes beyond the points. */
export function curve(ys: readonly number[], xOf: (i: number) => number) {
	return ys
		.map((y, i) => {
			if (i === 0) return `M${xOf(0).toFixed(1)} ${y.toFixed(1)}`;
			const middle = ((xOf(i - 1) + xOf(i)) / 2).toFixed(1);
			return `C${middle} ${ys[i - 1]?.toFixed(1)} ${middle} ${y.toFixed(1)} ${xOf(i).toFixed(1)} ${y.toFixed(1)}`;
		})
		.join(" ");
}

/** Thin strokes from zero to that line, as on the picture of a wrong forecast on the start page. */
export function hatch(
	ys: readonly number[],
	xOf: (i: number) => number,
	zero: number,
	strokes: number,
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
