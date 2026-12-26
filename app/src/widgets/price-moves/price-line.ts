/** One hour of a coin. A price is null when Pyth published none, and then the hour was cancelled. */
export type PriceHour = {
	/** "13:00". */
	time: string;
	start: number | null;
	end: number | null;
};
/** Percent of the width from the left and of the height from the top. */
type Point = { x: number; y: number };

const TOP = 8;
const HEIGHT = 78;

/** In percent. Null without one of the prices. */
export function changeOf(start: number | null, end: number | null) {
	return start === null || end === null ? null : (end / start - 1) * 100;
}

/**
 * The line of a coin: its price at the start of each hour and at the end of the last one. The line has a gap where
 * there was no price, because nobody knows what happened there.
 */
export function priceLine(hours: readonly PriceHour[]) {
	const prices = [
		...hours.map(({ start }) => start),
		hours.at(-1)?.end ?? null,
	];
	const known = prices.filter((price) => price !== null);
	const highest = Math.max(...known);
	const range = highest - Math.min(...known);
	const points = prices.map((price, index): Point | null =>
		price === null
			? null
			: {
					x: (index / hours.length) * 100,
					// A price that did not move is a line in the middle.
					y:
						range === 0
							? TOP + HEIGHT / 2
							: TOP + ((highest - price) / range) * HEIGHT,
				},
	);

	const parts: Point[][] = [];
	points.forEach((point, index) => {
		if (!point) return;
		if (points[index - 1]) parts.at(-1)?.push(point);
		else parts.push([point]);
	});
	const path = (part: readonly Point[]) =>
		`M${part.map(({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L")}`;

	return {
		points,
		line: parts.map(path).join(""),
		wash: parts
			.map(
				(part) =>
					`${path(part)}L${part.at(-1)?.x.toFixed(2)} 100L${part[0]?.x.toFixed(2)} 100Z`,
			)
			.join(""),
		/** Where the line ends now. */
		end: points.findLast((point) => point !== null) ?? null,
		last: known.at(-1) ?? null,
		change: changeOf(known[0] ?? null, known.at(-1) ?? null),
	};
}

export function formatPrice(price: number): string {
	const digits = price >= 1000 ? 0 : price >= 1 ? 2 : 4;
	return price.toLocaleString("en-US", {
		minimumFractionDigits: digits,
		maximumFractionDigits: digits,
	});
}
