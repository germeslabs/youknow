import { z } from "zod";

/** The numbers of a seller, for every tool that shows them. */
export const sellerStatsOutput = {
	rounds: z
		.int()
		.describe(
			"Rounds that count, sold or not. Never revealed forecasts count, ones at 45-55% for every asset do not",
		),
	soldRounds: z
		.int()
		.describe(
			"Rounds where another address bought. It can be the seller's second wallet, so this is no proof of demand",
		),
	unrevealedRounds: z
		.int()
		.describe(
			"Rounds where the forecast was never revealed. They are not in accuracy, so a seller can hide misses this way",
		),
	calls: z
		.int()
		.describe(
			"How many times the seller took a side on an asset. The assets of one round move together, so they count for less than separate rounds",
		),
	accuracy: z
		.int()
		.nullable()
		.describe(
			"Basis points of the calls that were right. Null without calls. Trust it only if unrevealedRounds is low and avgScorePercent agrees",
		),
	confidence: z
		.int()
		.nullable()
		.describe(
			"Mean probability the seller gave to these calls, in basis points. Well above accuracy: the seller is overconfident. Null without calls",
		),
	avgScorePercent: z
		.number()
		.describe(
			"Mean forecast score in percent. Each counted forecast has equal weight regardless of price or copies sold, including unsold forecasts. A negative mean does not imply that a buyer received more USDC than they paid. The maximum is 85.6. Sellers who are right as often as they say, at 60, 70 and 80%, average 6, 18 and 38. Guessing at the same confidence averages -4, -14 and -32",
		),
};
