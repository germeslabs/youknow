"use client";

import {
	type KeyboardEvent,
	type PointerEvent,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { canvasFor } from "#/widgets/banknotes/press";
import { cn } from "@/lib/utils";
import type { DrawChart, Point } from "./charts";
import styles from "./market.module.css";

/** A chart whose values can be read with the pointer, a finger or the arrow keys. Keep `draw` in `useMemo`. */
export function LineChart({
	draw,
	label,
	className,
}: {
	draw: DrawChart;
	/** What the chart shows, for somebody who does not see it. */
	label: string;
	className?: string;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const tip = useRef<HTMLSpanElement>(null);
	const [points, setPoints] = useState<Point[]>([]);
	/** Where the visitor points. The nearest value stays shown when the chart gets a new one. */
	const [target, setTarget] = useState<number | null>(null);

	useEffect(() => {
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

	const index =
		target === null
			? -1
			: points.reduce(
					(best, { x }, i) =>
						Math.abs(x - target) < Math.abs((points[best]?.x ?? 1e9) - target)
							? i
							: best,
					0,
				);
	const point = points[index];

	useLayoutEffect(() => {
		const node = tip.current;
		if (!node || !point) return;
		const room = (node.parentElement?.clientWidth ?? 0) - node.offsetWidth;
		const left = Math.min(room, point.x - node.offsetWidth / 2);
		node.style.left = `${Math.max(0, left)}px`;
	}, [point]);

	const follow = (event: PointerEvent<HTMLDivElement>) =>
		setTarget(event.clientX - event.currentTarget.getBoundingClientRect().left);
	const read = (event: KeyboardEvent) => {
		const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		if (!step || points.length === 0) return;
		event.preventDefault();
		const next = index < 0 ? points.length - 1 : index + step;
		setTarget(points[Math.max(0, Math.min(points.length - 1, next))]?.x ?? 0);
	};
	const shown = point ?? points.at(-1);
	return (
		<div
			className={cn(styles.chart, className)}
			role="slider"
			tabIndex={0}
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={Math.max(0, points.length - 1)}
			aria-valuenow={Math.max(0, index < 0 ? points.length - 1 : index)}
			aria-valuetext={shown ? `${shown.when} ${shown.value}` : label}
			onPointerMove={follow}
			onPointerDown={follow}
			onPointerLeave={() => setTarget(null)}
			onBlur={() => setTarget(null)}
			onKeyDown={read}
		>
			<canvas ref={canvas} />
			{point ? (
				<span aria-hidden="true">
					<i className={styles.cross} style={{ left: point.x }} />
					<i className={styles.spot} style={{ left: point.x, top: point.y }} />
					<span ref={tip} className={styles.tip}>
						{point.when} <b>{point.value}</b>
					</span>
				</span>
			) : null}
		</div>
	);
}
