"use client";
import { useCallback } from "react";
import { type Draw, Engraving } from "./artwork";
import {
	band,
	blend,
	hash,
	layRosette,
	NOTE,
	numeral,
	printRosette,
	type Tier,
} from "./press";

export const papers = {
	...NOTE,
	blank: { paper: "#EDF2F6", plate: "#DEE6F0", a: "#2B34B5", b: "#DB4527" },
};
export type Stock = keyof typeof papers;

type Print = { left: Stock; right: Stock };

/** The same engraved edge runs through the body and each coupon. */
export function Rim({ left, right }: Print) {
	const draw = useCallback<Draw>(
		(c, w, h) => {
			const { a } = papers[left],
				{ b } = papers[right];
			const mid = h / 2,
				thin = h > 24 ? 5 : 3.5;
			c.strokeStyle = blend(c, 0, w, a, b, a);
			c.lineWidth = 0.75;
			band(c, 0, w, mid, thin, { period: 48, pinch: 1, wave: 24, lines: 4 });
			c.lineWidth = 0.6;
			for (const y of [mid - thin - 3, mid + thin + 3]) {
				c.beginPath();
				c.moveTo(0, y);
				c.lineTo(w, y);
				c.stroke();
			}
		},
		[left, right],
	);
	return <Engraving draw={draw} />;
}

export function Plate({
	left,
	right,
	address,
	tier,
}: Print & { address: string; tier: Tier }) {
	const draw = useCallback<Draw>(
		(c, w, h) => {
			const first = papers[left],
				last = papers[right];
			const radius = Math.max(1, Math.min(w / 2 - 10, h / 2 - 9));
			const start = (hash(address) % 63) / 10,
				end = (hash(`${address}x`) % 63) / 10;
			c.strokeStyle = blend(c, 0, w, first.a, last.b);
			c.globalAlpha = 0.55;
			c.lineWidth = 0.7;
			for (let y = -15; y < h + 15; y += 5) {
				c.beginPath();
				for (let x = 0; x <= w; x += 3) {
					const u = x / Math.min(520, w),
						v = y / h;
					c.lineTo(
						x,
						y +
							8 * Math.sin(Math.PI * 3 * u + v * 5 + start) +
							4 * Math.sin(Math.PI * 6 * u - v * 8 + end),
					);
				}
				c.stroke();
			}
			c.globalAlpha = 1;
			const art = printRosette(
				{ id: address, tier },
				radius,
				[first.a, last.b],
				first.plate,
			);
			layRosette(c, art, w / 2, h / 2);
		},
		[left, right, address, tier],
	);
	return <Engraving draw={draw} />;
}

export function Denomination({
	text,
	paper,
	right,
}: {
	text: string;
	paper: Stock;
	right: boolean;
}) {
	const draw = useCallback<Draw>(
		(c, w, h) => {
			c.font = `600 100px ${getComputedStyle(document.documentElement).getPropertyValue("--besley") || "Besley"}, Georgia, serif`;
			c.letterSpacing = "-4px";
			const width = c.measureText(text).width;
			const size = Math.max(
				1,
				Math.min(((w - 8) * 100) / width, h / 0.86, 160),
			);
			numeral(
				c,
				text,
				right ? w - (width * size) / 100 - 6 : 0,
				h - size * 0.04,
				size,
				papers[paper],
			);
		},
		[text, paper, right],
	);
	return (
		<>
			<Engraving draw={draw} />
			<span className="[[data-printed]+&]:text-transparent forced-colors:text-ink">
				{text}
			</span>
		</>
	);
}

export function CouponBand({ paper }: { paper: Stock }) {
	const draw = useCallback<Draw>(
		(c, w, h) => {
			const { a, b } = papers[paper];
			c.lineWidth = 0.75;
			c.strokeStyle = blend(c, 0, w, b, a);
			if (h <= 48) {
				if (w > 32)
					band(c, 0, h, w / 2, Math.min(44, w / 2 - 4), {
						period: 48,
						pinch: 0.45,
						wave: 48,
						lines: 9,
						upright: true,
					});
			} else {
				band(c, 0, w, h / 2, h / 2 - 4, {
					period: w,
					pinch: 0.42,
					wave: w,
					lines: 14,
				});
			}
		},
		[paper],
	);
	return <Engraving draw={draw} />;
}
