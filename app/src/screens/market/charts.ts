import type { DrawChart } from "@/components/ui/line-chart";
import { area, scale, TOP } from "@/lib/line-drawing";
import { signed } from "./format";

const short = (value: number, digits: number) =>
	`${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(Number(value.toFixed(digits)))}`;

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
