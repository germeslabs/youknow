"use client";

import { type Draw, Engraving } from "#/widgets/banknotes/engraving";
import { band, blend, rosette } from "#/widgets/banknotes/press";
import type { Ctx } from "@/lib/canvas";

const [blue, red, ink, wrong, ground] = [
	"#2B34B5",
	"#DB4527",
	"#17174A",
	"#B5331A",
	"#F4F7F6",
];

/** An invented price during the round: it rises first and ends lower. From 0 to 1 in time. */
const walk = (() => {
	const points = [
		[0, 0],
		[0.12, 0.28],
		[0.24, 0.12],
		[0.4, 0.62],
		[0.5, 0.45],
		[0.63, 0.8],
		[0.76, 0.3],
		[0.86, -0.12],
		[0.94, -0.2],
		[1, -0.42],
	] as const;
	const noise = (i: number) => {
		const s = Math.sin(i * 127.1 + 11.7) * 43758.5453;
		return (s - Math.floor(s)) * 2 - 1;
	};
	return Array.from({ length: 121 }, (_, i) => {
		const t = i / 120;
		const j = Math.max(
			1,
			points.findIndex((point) => point[0] >= t),
		);
		const [a, u] = points[j - 1] ?? points[0];
		const [b, v] = points[j] ?? points[0];
		const k = (1 - Math.cos((Math.PI * (t - a)) / (b - a))) / 2;
		const shake = noise(i) * 0.035 + noise(Math.floor(i / 4) + 40) * 0.05;
		return [
			t,
			u + (v - u) * k + shake * Math.min(1, t * 12, (1 - t) * 12),
		] as const;
	});
})();
const end = walk.at(-1)?.[1] ?? 0;

/** Level lines, heaviest at the edges: the part of the price scale that the forecast covers. */
function zone(c: Ctx, w: number, top: number, bottom: number) {
	c.globalAlpha = 0.5;
	c.fillStyle = "#CFEBDF";
	c.fillRect(0, top, w, bottom - top);
	c.globalAlpha = 1;
	c.strokeStyle = blend(c, 0, w, blue, red);
	const n = Math.round((bottom - top) / 5);
	for (let i = 0; i <= n; i++) {
		const u = Math.abs((i / n) * 2 - 1);
		const y = top + ((bottom - top) * i) / n;
		c.lineWidth = i && i < n ? 0.45 + 1.1 * u * u : 2;
		c.beginPath();
		c.moveTo(0, y);
		c.lineTo(w, y);
		c.stroke();
	}
}

function label(c: Ctx, text: string, x: number, y: number, color = ink) {
	c.fillStyle = color;
	c.font = `500 16px ${getComputedStyle(document.documentElement).getPropertyValue("--besley") || "Besley"}, Georgia, serif`;
	c.fillText(text, x, y);
}

/** A sealed note and the coupons of its deposit. */
const seal: Draw = (c, w, h) => {
	const coupon = Math.min(48, w * 0.15);
	const radius = Math.min(92, (w - coupon * 3 - 32) / 2, h / 2 - 4);
	const top = 15;
	const height = h - top * 2;
	const x = radius * 2 + 26;
	rosette(
		c,
		{ id: "1042", tier: 90 },
		{ cx: radius + 2, cy: h / 2, radius, inks: [blue, red], paper: ground },
	);
	c.fillStyle = "#D6EFE5";
	c.fillRect(x, top, coupon * 3, height);
	c.strokeStyle = blend(c, x, x + coupon * 3, red, blue);
	c.lineWidth = 0.8;
	band(c, x, x + coupon * 3, h / 2, Math.min(70, height / 2 - 8), {
		period: coupon,
		pinch: 0.42,
		wave: coupon,
		lines: 14,
		phase: x,
	});
	// The perforation is cut out of the drawing.
	c.globalCompositeOperation = "destination-out";
	for (let i = 0; i <= 3; i++)
		for (let y = top + 5; y < top + height; y += 10) {
			c.beginPath();
			c.arc(x + i * coupon, y, 2.5, 0, Math.PI * 2);
			c.fill();
		}
	c.globalCompositeOperation = "source-over";
};

/** The opened forecast: the price will end above the start. */
const open: Draw = (c, w, h) => {
	const x = w - 62;
	const start = h * 0.68;
	zone(c, x, 30, start);
	label(c, "3,400", x + 10, start + 6);
	label(c, "Up", x + 10, 36);
};

/** The price against that forecast. It ends below the start, so the call is wrong. */
const settle: Draw = (c, w, h) => {
	const x = w - 62;
	const start = h * 0.68;
	const y = (value: number) => start - value * (start - 30);
	zone(c, x, 30, start);
	const line = () => {
		c.beginPath();
		for (const [t, value] of walk) c.lineTo(t * x, y(value));
		c.stroke();
	};
	c.strokeStyle = ground;
	c.lineWidth = 6;
	line();
	c.strokeStyle = wrong;
	c.lineWidth = 1.3;
	for (const [t, value] of walk)
		if (value < -0.02) {
			c.beginPath();
			c.moveTo(t * x, start);
			c.lineTo(t * x, y(value));
			c.stroke();
		}
	c.strokeStyle = ink;
	c.lineWidth = 2.2;
	line();
	c.fillStyle = wrong;
	c.beginPath();
	c.arc(x, y(end), 5.5, 0, Math.PI * 2);
	c.fill();
	label(c, "3,389", x + 12, y(end) + 6, wrong);
};

const figures = { seal, open, settle };

/** The picture of one step. The text beside it says the same. */
export function Figure({ name }: { name: keyof typeof figures }) {
	return (
		<div className="border-b-[1.5px] border-ink pb-3">
			<div className="relative h-[150px] md:h-[200px]">
				<Engraving draw={figures[name]} />
			</div>
		</div>
	);
}

const drawRibbon: Draw = (c, w, h) => {
	const period = w / Math.max(2, Math.round(w / 320));
	c.strokeStyle = blend(c, 0, w, blue, red, blue);
	c.lineWidth = 0.85;
	band(c, 0, w, h / 2, h / 2 - 6, {
		period,
		pinch: 0.2,
		wave: period / 2,
		lines: 26,
	});
	band(c, 0, w, h / 2, h / 2 - 18, {
		period,
		pinch: 0.2,
		wave: period,
		lines: 18,
		phase: period / 2,
	});
};

/** The engraved band above the footer. */
export function Ribbon() {
	return (
		<div className="relative h-[110px] md:h-[170px]">
			<Engraving draw={drawRibbon} />
		</div>
	);
}
