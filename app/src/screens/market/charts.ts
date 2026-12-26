import { blend, type Ctx, canvasFor } from "#/widgets/banknotes/press";
import { dollars, move, signed } from "./format";

/** Every chart is the same: a coloured line and even hatching under it. */
const [blue, rose, ink, soft, paper] = [
	"#2B34B5",
	"#C8607A",
	"#17174A",
	"#26304F",
	"#DDF3EA",
];
/** Free space above the line for the tooltip. */
const TOP = 46;

type Spot = readonly [x: number, y: number];
/** A value that the visitor can read with the pointer or the arrow keys. */
export type Point = { x: number; y: number; when: string; value: string };
export type DrawChart = (c: Ctx, w: number, h: number) => Point[];

function stroke(c: Ctx, ...spots: Spot[]) {
	c.beginPath();
	for (const [x, y] of spots) c.lineTo(x, y);
	c.stroke();
}

/** A smooth line through every point that never leaves the range of its neighbours, so the values on it are real. */
function trace(c: Ctx, spots: readonly Spot[]) {
	const slopes = spots.slice(1).map(([x, y], i) => {
		const [fromX, fromY] = spots[i] ?? [x, y];
		return (y - fromY) / (x - fromX || 1);
	});
	const tangents = spots.map((_, i) => {
		const before = slopes[i - 1] ?? slopes[i] ?? 0;
		const after = slopes[i] ?? before;
		return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
	});
	spots.forEach(([x, y], i) => {
		const from = spots[i - 1];
		if (!from) {
			c.lineTo(x, y);
			return;
		}
		const third = (x - from[0]) / 3;
		c.bezierCurveTo(
			from[0] + third,
			from[1] + (tangents[i - 1] ?? 0) * third,
			x - third,
			y - (tangents[i] ?? 0) * third,
			x,
			y,
		);
	});
}

function area(
	c: Ctx,
	spots: readonly Spot[],
	{
		from,
		to,
		foot,
		zero,
	}: { from: number; to: number; foot: number; zero?: number },
) {
	const first = spots[0];
	const last = spots.at(-1);
	if (!first || !last) return;
	const top = Math.min(...spots.map(([, y]) => y));
	const layer = document.createElement("canvas");
	const [w, h] = [to + 4, foot + 4];
	const l = canvasFor(layer, w, h);
	l.beginPath();
	l.moveTo(first[0], foot);
	trace(l, spots);
	l.lineTo(last[0], foot);
	l.save();
	l.clip();
	l.strokeStyle = blend(l, from, to, blue, rose);
	l.lineWidth = 1;
	const height = foot - top;
	for (let x = Math.floor((first[0] - height) / 8) * 8; x < last[0]; x += 8)
		stroke(l, [x, foot], [x + height, top]);
	l.restore();
	l.globalCompositeOperation = "destination-in";
	const fade = l.createLinearGradient(0, top, 0, foot);
	fade.addColorStop(0, "rgba(0,0,0,.42)");
	fade.addColorStop(1, "rgba(0,0,0,.08)");
	l.fillStyle = fade;
	l.fillRect(0, 0, w, h);
	c.drawImage(layer, 0, 0, w, h);
	if (zero !== undefined) {
		c.setLineDash([2, 5]);
		c.lineWidth = 1.2;
		c.strokeStyle = "rgba(23,23,74,.6)";
		stroke(c, [from, zero], [to, zero]);
		c.setLineDash([]);
	}
	c.strokeStyle = blend(c, from, to, blue, rose);
	c.lineWidth = 2.25;
	c.lineJoin = "round";
	c.lineCap = "round";
	c.beginPath();
	trace(c, spots);
	c.stroke();
	for (const [color, radius] of [
		[paper, 6.5],
		[ink, 4.5],
	] as const) {
		c.fillStyle = color;
		c.beginPath();
		c.arc(last[0], last[1], radius, 0, Math.PI * 2);
		c.fill();
	}
}

function label(c: Ctx, text: string, x: number, y: number, isMain = false) {
	const font = getComputedStyle(document.documentElement).getPropertyValue(
		"--schibsted-grotesk",
	);
	c.font = `${isMain ? 600 : 400} 14px ${font || "system-ui"}, sans-serif`;
	c.fillStyle = isMain ? ink : soft;
	c.textAlign = "left";
	c.textBaseline = "middle";
	c.fillText(text, x, y);
}

/** Light lines at round values. A value too close to a label in `busy` is left out. */
function scale(
	c: Ctx,
	{
		low,
		high,
		to,
		place,
		say,
		busy = [],
	}: {
		low: number;
		high: number;
		to: number;
		place: (value: number) => number;
		say: (value: number) => string;
		busy?: number[];
	},
) {
	const rough = (high - low) / 4;
	const power = 10 ** Math.floor(Math.log10(rough));
	const step =
		[1, 2, 5, 10].map((k) => k * power).find((size) => size >= rough * 0.8) ??
		power * 10;
	c.lineWidth = 1;
	c.strokeStyle = "rgba(23,23,74,.09)";
	for (let i = Math.ceil(low / step); i * step <= high + 1e-9; i++) {
		const y = place(i * step);
		stroke(c, [0, y], [to, y]);
		if (busy.every((other) => Math.abs(other - y) > 17))
			label(c, say(i * step), to + 12, y);
	}
}

const short = (value: number, digits: number) =>
	`${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(Number(value.toFixed(digits)))}`;

/** The price of one coin. The empty part on the right is the time that is left. */
export function drawPrice({
	prices,
	step,
	seconds,
	duration,
	tag,
	clock,
}: {
	prices: readonly number[];
	/** Seconds between two prices. */
	step: number;
	/** The time of the last price. */
	seconds: number;
	duration: number;
	/** The text at the end of the line. */
	tag: string;
	/** The time of day after so many seconds of the round. */
	clock: (seconds: number) => string;
}): DrawChart {
	return (c, w, h) => {
		const start = prices[0];
		if (!start) return [];
		const isNarrow = w < 620;
		const to = w - (isNarrow ? 90 : 104);
		const foot = h - 2;
		const bottom = foot - 64;
		const changes = prices.map((price) => (price / start - 1) * 100);
		const times = prices.map((_, i) =>
			i === prices.length - 1 ? seconds : i * step,
		);
		let high = Math.max(...changes, 0);
		let low = Math.min(...changes, 0);
		// The scale never gets narrower than 0.12%, so a tiny move looks tiny.
		const extra = Math.max(0, 0.12 - (high - low)) / 2;
		high += extra;
		low -= extra;
		const place = (value: number) =>
			TOP + ((high - value) / (high - low)) * (bottom - TOP);
		const zero = place(0);
		const spots = changes.map(
			(change, i): Spot => [((times[i] ?? 0) / duration) * to, place(change)],
		);
		if (spots.length < 2) spots.push([1, zero]);
		const [endX, endY] = spots.at(-1) ?? [0, zero];
		const isAtEdge = endX + 92 > to;
		const isNearStart = Math.abs(endY - zero) < 19;
		const away = zero + (endY > zero ? 19 : -19);
		const tagY = isNearStart ? away : endY;
		scale(c, {
			low,
			high,
			to,
			place,
			say: (value) => `${short(value, 4)}%`,
			busy: isAtEdge ? [zero, tagY] : [zero],
		});
		area(c, spots, { from: 0, to, foot, zero });
		label(c, "Start", to + 12, zero);
		label(
			c,
			tag,
			isAtEdge ? Math.max(endX + 14, to + 12) : endX + 14,
			tagY,
			true,
		);
		return prices.map((price, i) => ({
			x: spots[i]?.[0] ?? 0,
			y: spots[i]?.[1] ?? zero,
			when: clock(times[i] ?? 0),
			value: `${dollars(price)} ${move(changes[i] ?? 0)}`,
		}));
	};
}

export type Step = { value: number; when: string; text: string };

/** What came back on top of what was paid, round after round, in USDC. */
export const drawResult =
	(steps: readonly Step[]): DrawChart =>
	(c, w, h) => {
		const to = w - (w < 500 ? 38 : 44);
		const values = steps.map(({ value }) => value);
		const high = Math.max(0.01, ...values);
		const low = Math.min(0, ...values);
		const foot = h - 9;
		const place = (value: number) =>
			TOP + ((high - value) / (high - low)) * (foot - TOP - (low < 0 ? 10 : 0));
		const points = steps.map(({ value, when, text }, i) => ({
			x: (i / Math.max(1, steps.length - 1)) * to,
			y: place(value),
			when,
			value: text,
		}));
		scale(c, { low, high, to, place, say: (value) => short(value, 2) });
		area(
			c,
			points.map(({ x, y }) => [x, y]),
			{ from: 0, to, foot, ...(low < 0 && { zero: place(0) }) },
		);
		return points;
	};

/** The small chart of a card, without a scale. The dotted line is the start. */
export const drawRecord =
	(steps: readonly Step[]): DrawChart =>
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

/** Turns results of single rounds into the running total that a chart shows. */
export function addUp(
	results: readonly { gain: number; when: string }[],
	start: string,
): Step[] {
	let value = 0;
	return [
		{ value, when: start, text: "Start" },
		...results.map(({ gain, when }) => {
			value += gain;
			return { value, when, text: `${signed(value)} USDC` };
		}),
	];
}
