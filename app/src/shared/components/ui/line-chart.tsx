"use client";

import * as React from "react";

import { type Ctx, canvasFor } from "@/lib/canvas";
import { cn } from "@/lib/utils";

/** A value that can be read: its place in CSS pixels and the two texts of the tooltip. */
type ChartPoint = { x: number; y: number; when: string; value: string };
/** Draws the whole chart and returns its points from left to right. `@/lib/line-drawing` has the parts of a line. */
type DrawChart = (c: Ctx, width: number, height: number) => ChartPoint[];

/**
 * A chart whose values can be read with the pointer, a finger or the arrow keys. The caller draws the line and
 * formats the values. Keep `draw` in `useMemo`: a new function draws the chart again. The height comes from `className`.
 */
function LineChart({
	draw,
	label,
	emptyText = "No data yet",
	className,
}: {
	draw: DrawChart;
	/** What the chart shows, for somebody who does not see it. */
	label: string;
	/** Stands in the chart while it has no points. */
	emptyText?: string;
	className?: string;
}) {
	const canvas = React.useRef<HTMLCanvasElement>(null);
	const tip = React.useRef<HTMLSpanElement>(null);
	/** Null until the first drawing. */
	const [points, setPoints] = React.useState<ChartPoint[] | null>(null);
	/** The chosen point by its place in the series, so it stays chosen when a point is added or the size changes. */
	const [chosen, setChosen] = React.useState<number | null>(null);

	React.useEffect(() => {
		const node = canvas.current;
		if (
			!node ||
			typeof ResizeObserver === "undefined" ||
			!node.getContext("2d")
		)
			return;
		const paint = () => {
			const { clientWidth: w, clientHeight: h } = node;
			if (w && h) setPoints(draw(canvasFor(node, w, h), w, h));
		};
		const observer = new ResizeObserver(paint);
		observer.observe(node);
		document.fonts?.addEventListener("loadingdone", paint);
		return () => {
			observer.disconnect();
			document.fonts?.removeEventListener("loadingdone", paint);
		};
	}, [draw]);

	const last = (points?.length ?? 0) - 1;
	const index = chosen === null ? last : Math.min(chosen, last);
	const shown = points?.[index];
	const point = chosen === null ? undefined : shown;

	React.useLayoutEffect(() => {
		const node = tip.current;
		if (!node || !point) return;
		const room = (node.parentElement?.clientWidth ?? 0) - node.offsetWidth;
		const left = Math.min(room, point.x - node.offsetWidth / 2);
		node.style.left = `${Math.max(0, left)}px`;
	}, [point]);

	const follow = (event: React.PointerEvent<HTMLDivElement>) => {
		if (!points?.length) return;
		const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
		const distances = points.map((one) => Math.abs(one.x - x));
		setChosen(distances.indexOf(Math.min(...distances)));
	};
	const read = (event: React.KeyboardEvent) => {
		const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		if (!step || last < 0) return;
		event.preventDefault();
		setChosen(
			chosen === null ? last : Math.max(0, Math.min(last, index + step)),
		);
	};
	return (
		<div
			data-slot="line-chart"
			className={cn(
				"relative cursor-crosshair touch-pan-y rounded-[6px] select-none focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue",
				className,
			)}
			role="slider"
			tabIndex={0}
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={Math.max(0, last)}
			aria-valuenow={Math.max(0, index)}
			aria-valuetext={
				shown ? `${shown.when} ${shown.value}` : points ? emptyText : label
			}
			onPointerMove={follow}
			onPointerDown={follow}
			onPointerLeave={() => setChosen(null)}
			onBlur={() => setChosen(null)}
			onKeyDown={read}
		>
			<canvas
				ref={canvas}
				className="block size-full motion-safe:animate-[chart-reveal_1.1s_cubic-bezier(.4,.1,.3,1)_both]"
			/>
			{points?.length === 0 ? (
				// The wait keeps the text from flashing when the first data is on its way.
				<span
					aria-hidden="true"
					className="absolute inset-0 grid place-content-center text-center text-sm text-ink-soft motion-safe:animate-in motion-safe:fade-in motion-safe:fill-mode-backwards motion-safe:[animation-delay:.6s]"
				>
					{emptyText}
				</span>
			) : null}
			{point ? (
				<span
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 block"
				>
					<i
						className="absolute top-[38px] bottom-0 border-l border-ink/40"
						style={{ left: point.x }}
					/>
					<i
						className="absolute -mt-[5.5px] -ml-[5.5px] size-[11px] rounded-full border-[2.5px] border-brand-blue bg-white"
						style={{ left: point.x, top: point.y }}
					/>
					<span
						ref={tip}
						className="absolute top-0 max-w-full truncate rounded-[6px] bg-white px-3 py-1.5 text-sm leading-[1.45] shadow-[0_2px_10px_rgb(10_14_50/.12)]"
					>
						{point.when} <b className="font-semibold">{point.value}</b>
					</span>
				</span>
			) : null}
		</div>
	);
}

export { type ChartPoint, type DrawChart, LineChart };
