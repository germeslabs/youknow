import type { DrawChart } from "@/components/ui/line-chart";
import { area, label, type Spot, scale, TOP } from "@/lib/line-drawing";
import { dollars, move, signed } from "./format";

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
		const to = w - 52;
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
