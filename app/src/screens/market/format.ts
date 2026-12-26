/** Small sums need the third digit: the prices start at 0.05 USDC. */
export function amount(value: number): string {
	if (value >= 1 || value === 0) return value.toFixed(2);
	const text = value.toFixed(3);
	return text.endsWith("0") ? text.slice(0, -1) : text;
}

export const signed = (value: number) =>
	Math.abs(value) < 0.0005
		? "0.00"
		: `${value > 0 ? "+" : "−"}${amount(Math.abs(value))}`;

/** What somebody earned or lost in all, to the cent. */
export const balance = (value: number) =>
	Math.abs(value) < 0.005
		? "0.00"
		: `${value > 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}`;

/** A sum of many prices, to the cent. */
export const total = (value: number) => value.toFixed(2);

/** The move of a price. After the end even a tiny one decides, so it is not rounded to zero. */
export function move(value: number): string {
	const size = Math.abs(value);
	if (size === 0) return "0.000%";
	return `${value > 0 ? "+" : "−"}${size.toFixed(size < 0.0005 ? 4 : 3)}%`;
}

export const dollars = (value: number) =>
	`$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** 3214 is 3,214. */
export const count = (value: number) => value.toLocaleString("en-US");

export const plural = (value: number, one: string, many = `${one}s`) =>
	`${count(value)} ${value === 1 ? one : many}`;

export function ago(seconds: number): string {
	if (seconds < 5) return "just now";
	if (seconds < 60) return `${seconds} sec ago`;
	if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
	return `${Math.floor(seconds / 3600)} h ago`;
}

const DAY = 24 * 3600;

/** 14:05, or 26 Dec 14:05 when that was not in the last day. Without a zone in the zone of the browser. */
export function clock(
	time: number,
	{ zone, now, seconds }: { zone?: string; now: number; seconds?: boolean },
): string {
	return new Intl.DateTimeFormat("en-GB", {
		timeZone: zone,
		hour: "2-digit",
		minute: "2-digit",
		...(seconds && { second: "2-digit" }),
		...(Math.abs(now - time) > DAY && { day: "numeric", month: "short" }),
	})
		.format(time * 1000)
		.replace(" at ", " ")
		.replace(",", "");
}
