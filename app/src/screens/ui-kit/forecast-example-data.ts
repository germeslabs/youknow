import { usdc } from "#/features/forecast";
import type { Asset } from "#/features/product-display";
import type { ForecastResultProps } from "#/widgets/forecast";

export const seller = {
	address: "0x71c4aa10b2c97f0e5d8830cd4b1f5e2296ab9e02",
	name: "Meridian",
};
export const wallet = "0x4f1b81ce91e90c7c67f7987254b634e1fe03a2c8";

const eth: Asset = { symbol: "ETH", icon: "eth" };
const sol: Asset = { symbol: "SOL", icon: "sol" };
const btc: Asset = { symbol: "BTC" };

export const rounds = {
	"ETH and SOL": [eth, sol],
	"Only BTC": [btc],
	"BTC, ETH and SOL": [btc, eth, sol],
} satisfies Record<string, Asset[]>;
export type RoundName = keyof typeof rounds;

export const times = {
	starts: "14:00",
	ends: "14:55",
	revealDeadline: "15:56",
	voidAfter: "20:55",
};

/** What everybody can know about a forecast on sale. The answer is not here, because it is not known. */
export const sealedForecast = {
	address: seller.address,
	label: "Round 14",
	price: usdc(5),
	assets: rounds["ETH and SOL"],
};

/** Stands for the answer of the server after the buyer has signed in a round that has started. */
export function openForecastStub() {
	return [
		{ asset: eth, probability: 2000, endedHigher: null, change: "0.21" },
		{ asset: sol, probability: 8000, endedHigher: null, change: "-0.34" },
	];
}

type Facts = ForecastResultProps["facts"];
const end = Date.UTC(2026, 11, 26, 14, 55) / 1000;
const settledAt = end + 60;

export function openedFacts(
	calls: readonly [
		asset: Asset,
		probability: number,
		endedHigher: boolean,
		change: string,
	][],
): Facts {
	return {
		phase: "reveal",
		entry: "revealed",
		now: settledAt + 60,
		end,
		settledAt,
		calls: calls.map(([asset, probability, endedHigher, change]) => ({
			asset,
			probability,
			endedHigher,
			change,
		})),
	};
}
const hidden: Facts = {
	phase: "awaiting",
	entry: "sealed",
	now: end + 60,
	end,
	settledAt: null,
	calls: null,
};

type Ending = { facts: Facts; sold?: number };
/** Only facts: the components choose the ending, the words and the amounts. */
export const endings = {
	"Both right": {
		facts: openedFacts([
			[eth, 7100, true, "0.42"],
			[sol, 3800, false, "-0.65"],
		]),
	},
	"Both wrong": {
		facts: openedFacts([
			[eth, 2000, true, "0.42"],
			[sol, 8000, false, "-0.65"],
		]),
	},
	"One of two, the seller loses": {
		facts: openedFacts([
			[eth, 5800, true, "0.42"],
			[sol, 7000, false, "-0.65"],
		]),
	},
	"One of two, the seller earns": {
		facts: openedFacts([
			[eth, 7800, true, "0.42"],
			[sol, 5800, false, "-0.65"],
		]),
	},
	"One coin skipped, the other right": {
		facts: openedFacts([
			[eth, 6400, true, "0.42"],
			[sol, 5000, false, "-0.65"],
		]),
	},
	"No opinion": {
		facts: openedFacts([
			[eth, 5000, true, "0.42"],
			[sol, 5000, false, "-0.65"],
		]),
	},
	"Never opened": {
		facts: { ...hidden, phase: "closed", entry: "unrevealed", settledAt },
	},
	Cancelled: { facts: { ...hidden, phase: "voided", entry: "voided" } },
	Counting: { facts: hidden },
	"Waiting for the seller": {
		facts: { ...hidden, phase: "reveal", settledAt, now: settledAt + 900 },
	},
	"No end price": { facts: { ...hidden, now: end + 1200 } },
	"Nobody bought it": {
		facts: openedFacts([
			[eth, 6400, true, "0.42"],
			[sol, 4200, false, "-0.65"],
		]),
		sold: 0,
	},
} satisfies Record<string, Ending>;
export type EndingName = keyof typeof endings;
