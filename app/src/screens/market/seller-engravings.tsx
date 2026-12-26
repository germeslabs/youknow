"use client";

import { useCallback } from "react";
import { patternFor } from "#/widgets/agents/agent-mark";
import { type Draw, Engraving } from "#/widgets/banknotes/engraving";
import { blend } from "#/widgets/banknotes/press";

const TAU = Math.PI * 2;
const [BLUE, RED] = ["#2B34B5", "#DB4527"];

/** A flower that turns as its lines shrink to the middle. Its number of petals comes from the mark of the seller. */
export function SellerPlate({
	address,
	className,
}: {
	address: string;
	className?: string | undefined;
}) {
	const draw = useCallback<Draw>(
		(c, w) => {
			const { petals: own } = patternFor(address);
			// Three or four petals look like a propeller at this size.
			const petals = own < 5 ? own * 2 : own;
			const radius = w / 2 - 2;
			c.translate(w / 2, w / 2);
			c.strokeStyle = blend(c, -radius, radius, BLUE, RED);
			c.lineWidth = Math.max(0.6, Math.min(0.9, radius / 160));
			const lines = radius > 70 ? 30 : 20;
			for (let j = 0; j < lines; j++) {
				const part = j / lines;
				const size = radius * (1 - part * 0.84);
				const turn = (part * TAU) / petals;
				c.beginPath();
				for (let s = 0; s < 480; s++) {
					const angle = (s / 480) * TAU;
					const r = size * (0.82 + 0.17 * Math.cos(petals * angle));
					c.lineTo(r * Math.sin(angle + turn), -r * Math.cos(angle + turn));
				}
				c.closePath();
				c.stroke();
			}
		},
		[address],
	);
	return (
		<span aria-hidden="true" className={className}>
			<Engraving draw={draw} />
		</span>
	);
}

/** Three strands that cross each other. The knots grow to the middle of the page, so it does not repeat the start page. */
const drawBraid: Draw = (c, w, h) => {
	const knots = Math.max(3, Math.round(w / 210));
	const period = w / knots;
	c.strokeStyle = blend(c, 0, w, BLUE, RED, BLUE);
	c.lineWidth = 0.8;
	const strands = 3;
	const lines = 15;
	for (let strand = 0; strand < strands; strand++)
		for (let j = 0; j < lines; j++) {
			const part = j / (lines - 1) - 0.5;
			c.beginPath();
			for (let x = 0; x <= w; x += 2) {
				const swell = 0.45 + 0.55 * Math.sin((Math.PI * x) / w);
				const turn = (Math.PI * x) / period + (TAU * strand) / strands;
				const path = Math.sin(turn) * h * 0.3 * swell;
				// A strand is wide where it turns and thin where it crosses the others.
				const width = h * 0.34 * swell * (0.22 + 0.78 * Math.sin(turn) ** 2);
				c.lineTo(x, h / 2 + path + part * width);
			}
			c.stroke();
		}
};

/** The end of the page. */
export function Braid() {
	return (
		<div className="relative h-[120px] md:h-[200px]">
			<Engraving draw={drawBraid} />
		</div>
	);
}
