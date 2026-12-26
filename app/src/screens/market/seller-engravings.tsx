"use client";

import { useCallback } from "react";
import { patternFor } from "#/widgets/agents/agent-mark";
import { type Draw, Engraving } from "#/widgets/banknotes/engraving";
import { blend, lattice } from "#/widgets/banknotes/press";

const TAU = Math.PI * 2;
const [BLUE, RED] = ["#2B34B5", "#DB4527"];

/** The mark of a seller as large as a plate of a note: the same number of petals, with a star and rings inside. */
export function SellerPlate({
	address,
	className,
}: {
	address: string;
	className?: string | undefined;
}) {
	const draw = useCallback<Draw>(
		(c, w) => {
			const { petals, depth } = patternFor(address);
			const radius = w / 2 - 2;
			// Many shallow petals would look like a plain ring at this size.
			const deep = Math.max(0.13, depth);
			const edge = (r: number, bend: number) => (angle: number) =>
				radius * (r + bend * Math.cos(petals * angle));
			c.translate(w / 2, w / 2);
			c.strokeStyle = blend(c, -radius, radius, BLUE, RED);
			c.lineWidth = Math.max(0.55, Math.min(0.85, radius / 170));
			const outer = edge(0.99 - deep, deep);
			lattice(c, edge(0.6, -deep * 0.35), outer, petals * 3, 18);
			lattice(
				c,
				edge(0.52, -deep * 0.5),
				edge(0.63, -deep * 0.35),
				petals * 6,
				6,
			);
			// A star of ellipses turned around the centre, as on the start page.
			const count = petals * 6;
			for (let i = 0; i < count; i++) {
				const angle = (i / count) * Math.PI;
				const length = 0.44 + 0.07 * Math.cos(petals * 2 * angle);
				c.beginPath();
				c.ellipse(0, 0, radius * length, radius * 0.13, angle, 0, TAU);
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
