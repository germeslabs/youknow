import { formatExactUsdc, usdc } from "#/features/forecast";
import type { Asset } from "#/features/product-display";
import type { AgentForecast } from "#/widgets/ai-agents/agent-message";
import type { ForecastResultProps } from "#/widgets/forecast";
import type { CoinPrices } from "#/widgets/price-moves";

export const seller = {
	address: "0x71c4aa10b2c97f0e5d8830cd4b1f5e2296ab9e02",
	name: "Meridian",
};

const eth: Asset = { symbol: "ETH", icon: "eth" };
const sol: Asset = { symbol: "SOL", icon: "sol" };

export const times = {
	starts: "14:00",
	ends: "14:55",
	revealDeadline: "15:56",
	voidAfter: "20:55",
};

/** What everybody can know about a forecast on sale. The answer is not here, because it is not known. */
export const sealedForecast = {
	address: seller.address,
	price: usdc(5),
	assets: [eth, sol],
};

/** The same forecast in the message for an agent. */
export const forecastForAgent: AgentForecast = {
	entry: "12",
	seller: seller.name,
	starts: times.starts,
	ends: times.ends,
	price: formatExactUsdc(sealedForecast.price),
};

/** The end price of 11:00 never came. */
const moves = {
	starts: ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00"],
	ETH: [3352.1, 3361.8, 3344.6, 3359.2, 3365.4, 3380.3, 3394.5],
	SOL: [189.8, 189.4, 190.7, 189.5, 189.9, 188.6, 187.4],
};
export const priceMoves: CoinPrices[] = [eth, sol].map((asset) => {
	const prices = moves[asset === eth ? "ETH" : "SOL"];
	return {
		asset,
		hours: moves.starts.map((time, index) => ({
			time,
			start: prices[index] ?? null,
			end: time === "11:00" ? null : (prices[index + 1] ?? null),
		})),
	};
});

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
	"One coin without a side, the other right": {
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
