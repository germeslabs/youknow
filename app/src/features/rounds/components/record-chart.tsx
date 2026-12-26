"use client";

import { useMemo } from "react";
import { type DrawChart, LineChart } from "@/components/ui/line-chart";
import { area, TOP } from "@/lib/line-drawing";

type RecordStep = { value: number; when: string; text: string };

/** The small chart of a card, without a scale. The dotted line is the start. */
const drawRecord =
	(steps: readonly RecordStep[]): DrawChart =>
	(c, w, h) => {
		const values = steps.map(({ value }) => value);
		const high = Math.max(...values);
		const low = Math.min(...values);
		const foot = h - 2;
		const place = (value: number) =>
			TOP +
			((high - value) / (high - low || 1)) * (h * (low < 0 ? 0.86 : 0.8) - TOP);
		const points = steps.map(({ value, when, text }, i) => ({
			x: 20 + (i / Math.max(1, steps.length - 1)) * (w - 48),
			y: place(value),
			when,
			value: text,
		}));
		area(
			c,
			points.map(({ x, y }) => [x, y]),
			{ from: 20, to: w - 20, foot, zero: place(0) },
		);
		return points;
	};

/** A number and the line that led to it, one step for each round. */
export function RecordChart({
	value,
	title,
	text,
	steps,
	label,
	from,
	to,
	hint,
}: {
	value: string;
	title: string;
	text: string;
	steps: readonly RecordStep[];
	label: string;
	from: string;
	to: string;
	/** What it means to be above the dotted line. */
	hint: string;
}) {
	// The steps are new at every render. The chart is drawn again only when they say something else.
	const key = JSON.stringify(steps);
	const draw = useMemo(() => drawRecord(JSON.parse(key)), [key]);
	return (
		<div className="grid gap-2 *:min-w-0">
			<div className="rounded-[12px] bg-paper-mint pt-[22px] pb-[18px]">
				<div className="flex items-center gap-4 px-5">
					<span className="font-heading font-medium text-[42px] leading-none tracking-[-.035em] whitespace-nowrap lining-nums tabular-nums">
						{value}
					</span>
					<p>
						<b className="block font-semibold">{title}</b>
						{text}
					</p>
				</div>
				<LineChart draw={draw} label={label} className="mt-1 mb-2 h-[170px]" />
				<p className="flex justify-between px-5 text-[14px] text-ink/90">
					<span>{from}</span>
					<span>{to}</span>
				</p>
			</div>
			<p className="text-[14px] text-ink-soft">{hint}</p>
		</div>
	);
}
