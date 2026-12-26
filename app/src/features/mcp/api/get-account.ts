import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { describeAccount, summarizeAccount } from "../domain/account";
import type { McpMarket } from "../domain/market";
import { describeDelay, roundPhases } from "../domain/round";
import {
	addressField,
	cursorField,
	toCursor,
	toHex,
	toPosition,
} from "./fields";
import { registerTool } from "./register-tool";
import { sellerStatsOutput } from "./seller-stats-output";

const resultField = z
	.string()
	.describe(
		"What came back minus what went in, in USDC base units, for closed deals only",
	);

const testWalletField = z
	.string()
	.nullable()
	.describe("Not null: one of our own test wallets, traded by a script");

const purchasesOutput = {
	purchases: z.int(),
	spent: z.string().describe("The prices of all purchases, before refunds"),
	closedPurchases: z.int().describe("Purchases whose refund has been paid"),
	compensatedPurchases: z
		.int()
		.describe("Closed purchases that paid back more than their price"),
	averageCost: z
		.string()
		.nullable()
		.describe(
			"What a closed purchase cost after the refund. Negative: more came back than was paid. Null while nothing is closed",
		),
	result: resultField,
};

const assetsOutput = z
	.array(
		z.object({
			asset: z.string(),
			forecasts: z
				.int()
				.describe("Forecasts that had this asset, also never revealed ones"),
			calls: z.int().describe("How many of them took a side on this asset"),
			higherCalls: z
				.int()
				.describe(
					"Calls that said the price ends higher against the benchmark of the round",
				),
			accuracy: z
				.int()
				.nullable()
				.describe("Basis points of the calls that were right"),
			confidence: z
				.int()
				.nullable()
				.describe("Mean probability of the side in these calls, basis points"),
			avgScorePercent: z
				.number()
				.describe("Mean score on this asset. Never revealed counts as -160"),
		}),
	)
	.describe(
		"By asset. Each call is relative to the benchmark of its round, and one row can combine different benchmarks. Few calls prove little, and a difference between two assets even less",
	);

const kindField = z
	.string()
	.describe("Kind of rounds: demo, hour, day, week or month");

const output = z.object({
	summary: z.string(),
	warning: z.string().optional(),
	now: z.int().describe("Time of the latest block, in Unix seconds"),
	asOf: z
		.int()
		.nullable()
		.describe("Complete up to this time. Null: not read completely yet"),
	nextCursor: z
		.string()
		.nullable()
		.describe("For older deals. Everything else is the same on every page"),
	address: z.string(),
	testWallet: testWalletField,
	sold: z.object({
		entries: z.int(),
		copiesSold: z.int(),
		closedEntries: z.int(),
		result: resultField,
	}),
	bought: z
		.object({
			...purchasesOutput,
			compensation: z
				.string()
				.describe("The part of the refunds above the prices"),
			sellers: z.int().describe("How many sellers it bought from"),
		})
		.describe(
			"A buyer earns when a forecast was wrong, so this says what forecasts cost, not how good the buyer is",
		),
	sellerStats: z
		.array(
			z.object({
				kind: kindField,
				...sellerStatsOutput,
				assets: assetsOutput,
			}),
		)
		.describe(
			"Its forecasts, from the newest 200 entries of each market. Empty without history, which is not 0%. New wallets are free, so a good short history is easy to make",
		),
	boughtStats: z
		.array(z.object({ kind: kindField, assets: assetsOutput }))
		.describe(
			"How the forecasts it bought did, from the newest 200 purchases of each market",
		),
	boughtFrom: z
		.array(
			z.object({
				seller: z.string(),
				testWallet: testWalletField,
				...purchasesOutput,
			}),
		)
		.describe("The sellers it bought from most often, at most 50"),
	deals: z
		.array(
			z.object({
				side: z.enum(["sold", "bought"]),
				time: z.int(),
				round: z.string().describe("Pass it unchanged to get_round"),
				kind: kindField,
				phase: z.enum(roundPhases),
				benchmark: z
					.string()
					.describe("What the assets are compared with: USD or another asset"),
				entry: z.string(),
				seller: z.string(),
				testWallet: testWalletField.describe("About the seller"),
				price: z.string().describe("Of one copy, in USDC base units"),
				copiesSold: z.int().describe("Of this entry, to all buyers"),
				state: z
					.string()
					.describe(
						"sealed, revealed, unrevealed or voided. sealed in a closed round: the outcome is pending until our data reaches the reveal deadline",
					),
				forecast: z
					.array(
						z.object({
							asset: z.string(),
							probability: z.int().describe("Basis points for higher"),
							endedHigher: z
								.boolean()
								.nullable()
								.describe("Against the benchmark"),
						}),
					)
					.nullable()
					.describe(
						"Null until it is revealed after the round. Open one that you bought with get_forecast",
					),
				scorePercent: z.number().nullable(),
				result: z
					.string()
					.nullable()
					.describe(
						"What came back minus what went in, in USDC base units. Null until it is final",
					),
			}),
		)
		.describe("Entries and purchases, newest first"),
});

export function registerGetAccount(server: McpServer, market: McpMarket): void {
	registerTool(server, market.checkRate, {
		name: "get_account",
		title: "See the history of a seller or a buyer",
		description:
			"Shows what one address sold and bought: accuracy, confidence and score as a seller, also by asset, what its purchases cost after refunds, whom it bought from, and its deals with results. Use it before prepare_buy to check a seller from get_round, or with your own address to see your trades.",
		input: z.strictObject({
			address: addressField.describe("A seller, a buyer or your own wallet"),
			cursor: cursorField.optional(),
		}),
		output,
		isReadOnly: true,
		run: async ({ address, cursor }) => {
			const page = await market.readAccount(
				toHex(address),
				cursor ? toPosition(cursor) : undefined,
			);
			const warning = describeDelay(page);
			const more = page.nextCursor ? " Older deals with nextCursor." : "";
			return {
				summary: `${summarizeAccount(page)}${more}${warning ? ` ${warning}` : ""}`,
				...(warning && { warning }),
				now: page.now,
				asOf: page.asOf,
				nextCursor: toCursor(page.nextCursor),
				...describeAccount(page),
			};
		},
	});
}
