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
export const drawBraid: Draw = (c, w, h) => {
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

/** A ribbon that turns around itself again and again, a little faster to the right. */
export const drawRibbon: Draw = (c, w, h) => {
	const turns = Math.max(2, Math.round(w / 330));
	c.strokeStyle = blend(c, 0, w, BLUE, RED, BLUE);
	c.lineWidth = 0.8;
	const lines = 44;
	for (let j = 0; j < lines; j++) {
		const part = (j / (lines - 1)) * 2 - 1;
		c.beginPath();
		for (let x = -4; x <= w + 4; x += 3) {
			const at = x / w;
			const angle = Math.PI * turns * at;
			const middle = Math.sin(angle * 0.5 + 0.6) * h * 0.13;
			const twist = Math.cos(angle + part * 1.15);
			c.lineTo(x, h / 2 + middle + part * twist * h * 0.33);
		}
		c.stroke();
	}
};

/** Rows of loops, as if written by hand without lifting the pen. */
export const drawLoops: Draw = (c, w, h) => {
	const loops = Math.max(4, Math.round(w / 150));
	const period = w / loops;
	c.strokeStyle = blend(c, 0, w, BLUE, RED, BLUE);
	c.lineWidth = 0.8;
	const lines = 16;
	for (let j = 0; j < lines; j++) {
		const size = 0.35 + (0.65 * j) / (lines - 1);
		c.beginPath();
		for (let s = -120; s <= (loops + 1) * 120; s++) {
			const angle = (s / 120) * TAU;
			c.lineTo(
				(s / 120) * period - Math.sin(angle) * period * 0.82 * size,
				h / 2 + Math.cos(angle) * h * 0.4 * size,
			);
		}
		c.stroke();
	}
};

/** Ellipses that turn around one middle, for a round. */
export const drawStar: Draw = (c, w) => {
	const radius = w / 2 - 2;
	c.translate(w / 2, w / 2);
	c.strokeStyle = blend(c, -radius, radius, BLUE, RED);
	c.lineWidth = Math.max(0.6, Math.min(0.9, radius / 160));
	const count = radius > 70 ? 14 : 10;
	for (let j = 0; j < count; j++)
		for (const wide of [1, 0.9, 0.8]) {
			c.beginPath();
			c.ellipse(
				0,
				0,
				radius * wide,
				radius * 0.32,
				(j / count) * Math.PI,
				0,
				TAU,
			);
			c.stroke();
		}
};

/** Circles around one middle. Their number comes from the mark of the buyer. */
export function BuyerPlate({
	address,
	className,
}: {
	address: string;
	className?: string | undefined;
}) {
	const draw = useCallback<Draw>(
		(c, w) => {
			const { petals: own } = patternFor(address);
			const petals = own < 6 ? own * 2 : own;
			const radius = w / 2 - 2;
			c.translate(w / 2, w / 2);
			c.strokeStyle = blend(c, -radius, radius, BLUE, RED);
			c.lineWidth = Math.max(0.6, Math.min(0.9, radius / 160));
			for (let j = 0; j < petals; j++)
				for (const part of radius > 70 ? [1, 0.88, 0.76, 0.64] : [1, 0.75]) {
					const angle = (j / petals) * TAU;
					const size = radius * 0.5 * part;
					c.beginPath();
					c.arc(
						Math.cos(angle) * (radius - size),
						Math.sin(angle) * (radius - size),
						size,
						0,
						TAU,
					);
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
