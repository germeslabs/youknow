import { assetScore, SCORE_SCALE } from "@youknow/shared";
import type { PriceSeries } from "#/features/prices";
import type {
	MarketEntry,
	MarketRound,
	MarketSnapshot,
} from "#/features/rounds";
import { type Market, toMarket } from "#/screens/market/model";

/* Everything here is invented: addresses, prices, forecasts and results. Nothing depends on the real time. */

type Address = `0x${string}`;

const MARKET: Address = "0x00000000000000000000000000000000000000e1";

const sellers = {
	/** Right in 32 of 50 calls. */
	bull: "0x4b7e19c2a54b7e19c2a54b7e19c2a54b7e19c2a5",
	/** Right in 15 of 30 calls. */
	even: "0xd31f8a06b7d31f8a06b7d31f8a06b7d31f8a06b7",
	/** Has only 12 calls. */
	owl: "0x72c05be49172c05be49172c05be49172c05be491",
	/** Has no finished rounds. */
	fresh: "0xe60b4d9c13e60b4d9c13e60b4d9c13e60b4d9c13",
} as const;

const buyers = {
	first: "0x95d2b3f07c95d2b3f07c95d2b3f07c95d2b3f07c",
	outside: "0x0c68e1a7490c68e1a7490c68e1a7490c68e1a749",
	/** Waits for its first result until the round is settled. */
	waiting: "0xa840f79d25a840f79d25a840f79d25a840f79d25",
} as const;

const ours: Record<Address, string> = {
	[sellers.bull]: "youknow test seller: bull",
	[sellers.owl]: "youknow test seller: owl",
	[buyers.first]: "youknow test buyer 1",
};
const others: Record<Address, string> = {
	[sellers.even]: "youknow test seller: even",
	[sellers.fresh]: "youknow test seller: fresh",
	[buyers.outside]: "youknow test buyer 2",
	[buyers.waiting]: "youknow test buyer 3",
};

const ROUND = 600;
/** The round on the first screen goes from 10:00 to 10:10 UTC. */
const START = Date.UTC(2026, 0, 15, 10) / 1000;
const END = START + ROUND;

/** The coins of every round. `move` is how far the price goes in the round on the first screen, in percent. */
const coins = [
	{ symbol: "BTC", from: 84_000, move: 0.21 },
	{ symbol: "ETH", from: 2_950, move: -0.16 },
	{ symbol: "SOL", from: 126, move: 0.34 },
];

/** A line with a few waves that starts at `from` and ends on the side of `move`. */
const priceAt = ({ from, move }: (typeof coins)[number], second: number) =>
	from *
	(1 + (move / 100) * (second / ROUND + 0.35 * Math.sin((second * 7) / ROUND)));

function pricesUntil(seconds: number): PriceSeries {
	const step = 10;
	const times = Array.from({ length: Math.ceil(seconds / step) + 1 }, (_, i) =>
		Math.min(i * step, seconds),
	);
	return {
		step,
		seconds,
		prices: Object.fromEntries(
			coins.map((coin) => [
				coin.symbol,
				times.map((time) => priceAt(coin, time)),
			]),
		),
	};
}

type Forecast = {
	seller: Address;
	/** In USDC. */
	price: number;
	buyers?: Address[];
	maxCopies?: number;
	isReady?: boolean;
	/** For each coin whether the seller was right, null without a side. Left out while the forecast is sealed. */
	calls?: (boolean | null)[] | "never opened";
	/** How sure the seller was, in percent. */
	sure?: number;
};

/** What the seller earns when nobody opened the forecast: docs/specs/backend.md, section 7. */
const NEVER_OPENED = -1.6;

/** A round without `ups` has no result yet. */
function roundOf(
	id: number,
	start: number,
	forecasts: Forecast[],
	{ ups, isVoided = false }: { ups?: boolean[]; isVoided?: boolean } = {},
): MarketRound {
	return {
		chainId: 84532,
		market: MARKET,
		roundId: `${id}`,
		kind: "demo",
		start,
		end: start + ROUND,
		isSettled: ups !== undefined,
		isVoided,
		assets: coins.map((coin, i) => {
			const up = ups?.[i] ?? null;
			const size = Math.abs(coin.move) * (up ? 1 : -1);
			return {
				symbol: coin.symbol,
				startPrice: up === null ? null : priceAt(coin, 0),
				endPrice: up === null ? null : priceAt({ ...coin, move: size }, ROUND),
				up,
			};
		}),
		entries: forecasts.map((forecast, i): MarketEntry => {
			const { calls, sure = 65 } = forecast;
			const probs =
				ups && Array.isArray(calls)
					? calls.map((right, coin) => {
							if (right === null) return 5_000;
							return (right === ups[coin] ? sure : 100 - sure) * 100;
						})
					: null;
			const score = probs
				? probs.reduce(
						(total, chance, coin) =>
							total + Number(assetScore(chance, ups?.[coin] ?? false)),
						0,
					) /
					probs.length /
					Number(SCORE_SCALE)
				: calls === "never opened"
					? NEVER_OPENED
					: null;
			const price = Math.round(forecast.price * 1e6);
			return {
				entryId: `${id * 10 + i}`,
				seller: forecast.seller,
				price,
				maxCopies: forecast.maxCopies ?? 5,
				envelopeReady: forecast.isReady ?? true,
				probs,
				score,
				purchases: (forecast.buyers ?? []).map((buyer, copy) => ({
					buyer,
					// Early enough that the copies for the next round are already sold.
					time: start - 780 + i * 30 + copy * 20,
					back: isVoided
						? price
						: score === null
							? null
							: Math.round(price * (1 - score)),
				})),
			};
		}),
	};
}

/** How many coins each seller called right in the finished rounds, from the oldest to the newest. */
const rightByRound = {
	bull: [3, 2, 3, 1, 2, 3, 2, 1, 2, 3, 0, 2, 3, 2, 1, 2, 0],
	even: [2, 1, 1, 2, 0, 2, 3, 1, 2, 1],
	owl: [3, 2, 1, 3],
};
/** In this round Bull took no side on the last coin. */
const NO_SIDE = 4;
const FINISHED = rightByRound.bull.length;

const callsFor = (right: number, round: number) =>
	coins.map((_, coin) => (coin + round) % coins.length < right);

const finished = rightByRound.bull.map((right, i) => {
	const forecasts: Forecast[] = [
		{
			seller: sellers.bull,
			price: 0.05,
			buyers: [buyers.first, buyers.outside],
			calls: i === NO_SIDE ? [true, true, null] : callsFor(right, i),
		},
	];
	const even = rightByRound.even[i - FINISHED + rightByRound.even.length];
	if (even !== undefined)
		forecasts.push({
			seller: sellers.even,
			price: 0.06,
			buyers: [buyers.outside],
			calls: callsFor(even, i + 1),
			sure: 60,
		});
	const owl = rightByRound.owl[i - FINISHED + rightByRound.owl.length];
	if (owl !== undefined)
		forecasts.push({
			seller: sellers.owl,
			price: 0.08,
			buyers: [buyers.first],
			calls: callsFor(owl, i + 2),
			sure: 70,
		});
	if (i === FINISHED - 6)
		forecasts.push({
			seller: sellers.owl,
			price: 0.05,
			buyers: [buyers.first],
			calls: "never opened",
		});
	return roundOf(i + 2, START - (FINISHED - i) * ROUND, forecasts, {
		ups: coins.map((_, coin) => (coin + i) % 2 === 0),
	});
});

const cancelled = roundOf(
	1,
	START - (FINISHED + 1) * ROUND,
	[{ seller: sellers.even, price: 0.06, buyers: [buyers.first] }],
	{ isVoided: true },
);

const next = roundOf(20, END + ROUND, [
	{ seller: sellers.bull, price: 0.05, buyers: [buyers.first], maxCopies: 4 },
	{
		seller: sellers.even,
		price: 0.06,
		buyers: [buyers.first, buyers.outside],
		maxCopies: 2,
	},
	{ seller: sellers.owl, price: 0.08 },
	{ seller: sellers.fresh, price: 0.05, maxCopies: 3 },
	{ seller: sellers.bull, price: 0.1, maxCopies: 1 },
	{ seller: sellers.owl, price: 0.12, isReady: false },
]);

/** The round on the first screen: three copies of two sellers for 0.18 USDC. */
const current = (isSettled: boolean) => {
	const calls = (...right: boolean[]) => (isSettled ? { calls: right } : {});
	return roundOf(
		19,
		START,
		[
			{
				seller: sellers.bull,
				price: 0.05,
				buyers: [buyers.first, buyers.outside],
				...calls(true, false, true),
			},
			{
				seller: sellers.owl,
				price: 0.08,
				buyers: [buyers.waiting],
				...calls(false, false, true),
			},
		],
		isSettled ? { ups: coins.map(({ move }) => move > 0) } : {},
	);
};

export const states = [
	"running",
	"counting",
	"settled",
	"empty",
	"stale",
] as const;
export type State = (typeof states)[number];

/** The time of the data. 65 seconds are left in the round, or it has just ended. */
const times: Record<State, number> = {
	running: END - 65,
	counting: END + 20,
	settled: END + 40,
	empty: END - 65,
	stale: END - 65,
};
/** The last update of the stale market was so many seconds ago. */
const STALE_FOR = 40;

/** The market in one state, with a clock that stands still. */
export function marketIn(
	state: State,
	{ onlyOurs }: { onlyOurs: boolean },
): { market: Market; now: number; prices: PriceSeries; isLive: boolean } {
	const time = times[state];
	const isLive = state !== "stale";
	const snapshot: MarketSnapshot = {
		now: time,
		asOf: time,
		isCut: false,
		rounds:
			state === "empty"
				? []
				: [next, current(state === "settled"), ...finished, cancelled],
		testWallets: onlyOurs ? { ...ours, ...others } : ours,
	};
	return {
		market: toMarket(snapshot),
		now: isLive ? time : time + STALE_FOR,
		prices: pricesUntil(Math.min(time - START, ROUND)),
		isLive,
	};
}

/** One forecast for each state of its card. The pages have no link to some of them. */
export const forecasts = [
	{ label: "On sale", id: 200 },
	{ label: "This round", id: 190 },
	{ label: "Seller earned", id: 20 },
	{ label: "Seller paid", id: 180 },
	{ label: "No side", id: 60 },
	{ label: "Never opened", id: 132 },
	{ label: "Cancelled", id: 10 },
].map(({ label, id }) => ({ label, key: `${id}-${MARKET.slice(2, 8)}` }));
