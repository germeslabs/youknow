/** How prices have moved, in units of a usual move over the same time. Above zero they went up. */
export type Signal = { short: number; long: number };

export type SellerStyle = {
	/** The variable `<name>_PRIVATE_KEY` has the key. */
	name: string;
	/** USDC base units for a copy. */
	price: bigint;
	/** How likely a buyer takes a copy, from 0 to 1. */
	demand: number;
	/** The probability in basis points that the price ends higher. `random` is from 0 to 1. */
	choose: (signal: Signal, random: number) => number;
};

const toward = (up: boolean, strength: number) => (up ? 5000 + strength : 5000 - strength);
/** At least 56%: closer to 50% a forecast says nothing. */
const sized = (signal: number, most: number) => toward(signal >= 0, Math.min(600 + Math.abs(signal) * 700, most));

/**
 * Test sellers with different habits, so that their histories differ. Nobody claims that one of them can predict a price:
 * a few minutes of past prices say almost nothing about the next ones.
 */
export const sellers: readonly SellerStyle[] = [
	// A coin with a random confidence.
	{ name: "SELLER", price: 100_000n, demand: 0.7, choose: (_, random) => toward(random < 0.5, 600 + ((random * 1000) % 1) * 2400) },
	// Follows the last minutes.
	{ name: "TREND", price: 80_000n, demand: 0.8, choose: ({ short }) => sized(short, 2000) },
	// Expects the last move to turn back.
	{ name: "CONTRARIAN", price: 50_000n, demand: 0.5, choose: ({ short }) => sized(-short, 2000) },
	// Follows the last hour and never says more than 60%.
	{ name: "CAREFUL", price: 50_000n, demand: 0.6, choose: ({ long }) => sized(long, 1000) },
	// Follows the last minutes and always says 80%.
	{ name: "OVERCONFIDENT", price: 50_000n, demand: 0.6, choose: ({ short }) => toward(short >= 0, 3000) },
	// New to buyers: most of its copies stay unsold.
	{ name: "NEWCOMER", price: 50_000n, demand: 0.15, choose: ({ short, long }) => sized((short + long) / 2, 1500) },
	// Follows the last hour with full confidence in strong moves.
	{ name: "PATIENT", price: 80_000n, demand: 0.7, choose: ({ long }) => sized(long, 3000) },
	// Expects the last hour to turn back.
	{ name: "SKEPTIC", price: 50_000n, demand: 0.5, choose: ({ long }) => sized(-long, 1500) },
	// Always expects higher prices.
	{ name: "BULL", price: 50_000n, demand: 0.6, choose: (_, random) => 5800 + Math.round(random * 700) },
	// Always expects lower prices.
	{ name: "BEAR", price: 50_000n, demand: 0.4, choose: (_, random) => 4200 - Math.round(random * 700) },
];

export const buyers = ["BUYER", "BUYER_2", "BUYER_3", "BUYER_4", "BUYER_5", "BUYER_6"] as const;

/** The first seller and the first buyer have wallets already. */
export const newMembers: readonly string[] = [...sellers.slice(1).map(({ name }) => name), ...buyers.slice(1)];

/** Prices of the last minutes, the newest first. */
export function readSignal(closes: readonly number[]): Signal {
	const moves = closes.slice(0, -1).map((close, index) => Math.log(close / (closes[index + 1] ?? close)));
	const usual = Math.sqrt(moves.reduce((sum, move) => sum + move * move, 0) / Math.max(moves.length, 1));
	const over = (minutes: number) => {
		const [last, first] = [closes[0], closes[Math.min(minutes, closes.length - 1)]];
		if (!last || !first || usual === 0) return 0;
		return Math.log(last / first) / (usual * Math.sqrt(minutes));
	};
	return { short: over(10), long: over(60) };
}

/** A number from 0 to 1 that is the same in every pass and after a restart. */
export function drawFrom(text: string): number {
	let hash = 2_166_136_261;
	for (const char of text) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16_777_619) >>> 0;
	hash = Math.imul(hash ^ (hash >>> 15), 2_246_822_507) >>> 0;
	return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32;
}
