import { type Ctx, canvasFor } from "./canvas";

/** Every chart is the same: a coloured line and even hatching under it. */
const [blue, rose, ink, soft, paper] = [
	"#2B34B5",
	"#C8607A",
	"#17174A",
	"#26304F",
	"#DDF3EA",
];
/** Free space above the line for the tooltip. */
export const TOP = 46;

export type Spot = readonly [x: number, y: number];

function gradient(c: Ctx, from: number, to: number) {
	const ink = c.createLinearGradient(from, 0, to, 0);
	ink.addColorStop(0.12, blue);
	ink.addColorStop(0.88, rose);
	return ink;
}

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

/** The line of a series with hatching down to `foot`, a dot at its end and a dotted line at `zero`. */
export function area(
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
	l.strokeStyle = gradient(l, from, to);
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
	c.strokeStyle = gradient(c, from, to);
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

export function label(
	c: Ctx,
	text: string,
	x: number,
	y: number,
	isMain = false,
) {
	const font = getComputedStyle(document.documentElement).getPropertyValue(
		"--schibsted-grotesk",
	);
	c.font = `${isMain ? 600 : 400} 14px ${font || "system-ui"}, sans-serif`;
	c.fillStyle = isMain ? ink : soft;
	c.textAlign = "left";
	c.textBaseline = "middle";
	c.fillText(text, x, y);
}

/** Light lines at round values, from the left side to `to`, and their labels after it. A value too close to a label in `busy` is left out. */
export function scale(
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
