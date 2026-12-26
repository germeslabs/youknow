import { expect, it } from "vitest";
import type { MarketRound } from "#/features/rounds";
import {
	buyerHistory,
	generousSellers,
	outsideResults,
	rankedBuyers,
	resultByRound,
	resultsOf,
} from "./buyer-results";
import { addUp } from "./charts";
import { toMarket } from "./model";

const START = Date.UTC(2026, 11, 26, 10) / 1000;
const address = (digit: number) => `0x${`${digit}`.repeat(40)}` as const;
const [buyer, other, bull, bear] = [
	address(3),
	address(4),
	address(5),
	address(6),
];

/** One purchase in a round of its own. Round number 1 ends at 10:10 UTC. */
type Purchase = {
	seller?: string;
	buyer?: string;
	price?: number;
	back: number | null;
};

const marketOf = (
	purchases: readonly Purchase[],
	testWallets: Record<string, string> = {},
) => {
	const rounds = purchases.map(
		({ seller = bull, buyer: from = buyer, price = 0.1, back }, i) =>
			({
				chainId: 84532,
				market: address(1),
				roundId: `${i + 1}`,
				kind: "demo",
				start: START + i * 600,
				end: START + (i + 1) * 600,
				isSettled: back !== null,
				isVoided: false,
				assets: [],
				entries: [
					{
						entryId: `${i + 1}`,
						seller,
						price: Math.round(price * 1e6),
						maxCopies: 5,
						envelopeReady: true,
						probs: null,
						score: back === null ? null : 1 - back / price,
						purchases: [
							{
								buyer: from,
								time: START + i * 600 - 60,
								back: back === null ? null : Math.round(back * 1e6),
							},
						],
					},
				],
			}) as MarketRound,
	);
	const now = START + purchases.length * 600;
	return toMarket({ now, asOf: now, isCut: false, rounds, testWallets });
};
const accountOf = (market: ReturnType<typeof marketOf>, key: string) => {
	const account = market.accounts.get(key);
	if (!account) throw new Error("No account");
	return account;
};
const times = (count: number, purchase: Purchase) =>
	Array.from({ length: count }, () => purchase);

const example: Purchase[] = [
	{ back: 0.15 },
	{ back: 0.06, seller: bear },
	{ back: null, price: 0.08 },
];

it("counts a waiting purchase as bought and nowhere else", () => {
	const market = marketOf(example);
	const account = accountOf(market, buyer);
	const { results, waiting, latest } = buyerHistory(account);
	expect(account.bought).toHaveLength(3);
	expect(waiting).toBe(1);
	expect(results).toMatchObject({ deals: 2, extra: 1 });
	expect(results.paid).toBeCloseTo(0.2);
	expect(results.back).toBeCloseTo(0.21);
	expect(results.gain).toBeCloseTo(0.01);
	expect(results.average).toBeCloseTo(0.005);
	expect(results.ratio).toBeCloseTo(1.05);
	expect(latest.map(({ entry }) => entry.id)).toEqual(["2", "1"]);

	const steps = addUp(
		resultByRound(market.rounds, account.bought).map(({ gain }) => ({
			gain,
			when: "",
		})),
		"",
	);
	expect(steps.map(({ text }) => text)).toEqual([
		"Start",
		"+0.05 USDC",
		"+0.01 USDC",
	]);
});

it("adds the last purchase once when its result arrives, also when nothing came back", () => {
	const market = marketOf([...example.slice(0, 2), { back: 0, price: 0.08 }]);
	const { results, waiting } = buyerHistory(accountOf(market, buyer));
	expect(waiting).toBe(0);
	expect(results.deals).toBe(3);
	expect(results.gain).toBeCloseTo(-0.07);
	expect(resultsOf(market.closed)).toEqual(results);
});

it("counts a dear deal in the ratio like a cheap one", () => {
	const { results } = buyerHistory(
		accountOf(
			marketOf([{ back: 2, price: 1 }, { back: 0.05 }, { back: 0.05 }]),
			buyer,
		),
	);
	expect(results.ratio).toBeCloseTo(1);
});

it("makes up no average and no ratio without finished purchases", () => {
	const market = marketOf([{ back: null }, { back: null }]);
	const { results, sellers, waiting, latest } = buyerHistory(
		accountOf(market, buyer),
	);
	expect(results).toMatchObject({ deals: 0, average: null, ratio: null });
	expect(sellers).toEqual([]);
	expect(waiting).toBe(2);
	expect(latest.map(({ entry }) => entry.id)).toEqual(["2", "1"]);
	expect(resultsOf([])).toMatchObject({ average: null, ratio: null });
});

it("ranks sellers by how often they paid extra, not by how much", () => {
	const often = [
		...times(8, { back: 0.11 }),
		...times(2, { back: 0.05 }),
	] satisfies Purchase[];
	const much = [
		...times(4, { back: 0.25, seller: bear }),
		...times(6, { back: 0.05, seller: bear }),
	] satisfies Purchase[];
	const rare = times(9, { back: 0.25, seller: other });
	const rows = generousSellers(marketOf([...much, ...rare, ...often]));
	expect(rows.map(({ seller }) => seller)).toEqual([bull, bear]);
});

it("puts more deals first when sellers paid extra equally often", () => {
	const rows = generousSellers(
		marketOf([
			...times(10, { back: 0.15, seller: bear }),
			...times(11, { back: 0.15 }),
		]),
	);
	expect(rows.map(({ seller }) => seller)).toEqual([bull, bear]);
});

it("compares only deals without our agents, from 30 of them", () => {
	const ours = { [bear]: "youknow test seller: bear" };
	const mixed = [
		...times(29, { back: 0.12 }),
		...times(5, { back: 0, seller: bear }),
	];
	expect(outsideResults(marketOf(mixed, ours))).toBeUndefined();
	const enough = outsideResults(marketOf([{ back: 0.12 }, ...mixed], ours));
	expect(enough?.deals).toBe(30);
	expect(enough?.ratio).toBeCloseTo(1.2);
});

it("lists the buyer with the best result first", () => {
	const market = marketOf([{ back: 0.02 }, { back: 0.12, buyer: other }]);
	expect(rankedBuyers(market).map(({ buyer }) => buyer.address)).toEqual([
		other,
		buyer,
	]);
});

it("compares all sellers with enough deals and lists three purchases", () => {
	const sellers = [2, 5, 6, 7, 8, 9].map(address);
	const market = marketOf(
		sellers.flatMap((seller) => times(10, { back: 0.15, seller })),
	);
	expect(generousSellers(market)).toHaveLength(6);
	expect(buyerHistory(accountOf(market, buyer)).latest).toHaveLength(3);
});

it("puts the seller with the most purchases first in a card, then the better result", () => {
	const market = marketOf([
		{ back: 0.05, seller: other },
		{ back: 0.15, seller: bear },
		...times(2, { back: 0.05 }),
	]);
	const { sellers } = buyerHistory(accountOf(market, buyer));
	expect(sellers.map(({ seller }) => seller)).toEqual([bull, bear, other]);
});
