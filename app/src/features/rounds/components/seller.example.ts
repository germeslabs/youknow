import type { ComponentProps } from "react";
import type { SellerCard } from "./seller-card";
import type { SellerRow } from "./seller-ranking";

/** Rounds of ten minutes from 08:00 on with two calls in each, by how many of the two were right. */
const roundsOf = (right: string) =>
	[...right].map((count, i) => ({
		start: clock(i),
		end: clock(i + 1),
		calls: 2,
		rightCalls: Number(count),
	}));

const clock = (tens: number) =>
	`${String(8 + Math.floor(tens / 6)).padStart(2, "0")}:${tens % 6}0`;

const often = {
	name: "Seller A",
	calls: 50,
	rightCalls: 32,
	rounds: roundsOf("2101212211022112120122120"),
};
const half = {
	name: "Seller B",
	calls: 30,
	rightCalls: 15,
	rounds: roundsOf("102101120121210"),
};

/**
 * Invented sellers for the UI kit and the tests. A is right in 32 of 50 calls and B in 15 of 30, so only A beats a
 * coin flip. The buyers of A gained 0.12 USDC, which A lost.
 */
export const sellerRowsExample = [
	{
		...often,
		id: "a",
		identity: often.name,
		link: { href: "#seller-a" },
		coins: new Map([
			["ETH", { calls: 25, rightCalls: 18 }],
			["BTC", { calls: 25, rightCalls: 14 }],
		]),
		sure: 61.2,
		isTooSure: false,
		result: { kind: "lost", amount: "−0.12" },
		isBetter: true,
	},
	{
		...half,
		id: "b",
		identity: half.name,
		link: { href: "#seller-b" },
		coins: new Map([
			["ETH", { calls: 15, rightCalls: 9 }],
			["BTC", { calls: 15, rightCalls: 6 }],
		]),
		sure: 80,
		isTooSure: true,
		result: { kind: "earned", amount: "+0.31" },
		isBetter: false,
	},
] satisfies SellerRow[];

export const sellerCardExample = {
	record: often,
	finishedRounds: 26,
	copiesSold: 14,
	result: { kind: "lost", amount: "0.12" },
	offer: { price: "0.08", copiesLeft: 1, closesIn: 95 },
} satisfies ComponentProps<typeof SellerCard>;

/** All the calls of this one still wait for their result. */
export const newSellerExample = {
	record: { name: "Seller D", calls: 0, rightCalls: 0, rounds: [] },
	finishedRounds: 0,
	copiesSold: 0,
	result: { kind: "even", amount: "0.00" },
} satisfies ComponentProps<typeof SellerCard>;
