import type { McpServer } from "@modelcontextprotocol/server";
import { feeds } from "@youknow/shared";
import { z } from "zod";
import type { McpMarket } from "../domain/market";
import { formatTime, formatUsdc } from "../domain/money";
import {
	describeDelay,
	describeEntry,
	describeRound,
	describeSellers,
	roundPhases,
} from "../domain/round";
import {
	cursorField,
	referenceField,
	toCursor,
	toPosition,
	toReference,
} from "./fields";
import { registerTool } from "./register-tool";

const roundOutput = {
	round: z.string().describe("Pass it unchanged to get_round, prepare_commit"),
	kind: z.string().describe("demo, hour, day, week or month"),
	phase: z
		.enum(roundPhases)
		.describe(
			"open: forecasts are sold and bought, new ones until 60 seconds before the start. live: buyers can open them. awaiting: waits for the final prices. reveal: forecasts are being revealed. closed: finished. voided: everybody gets their money back",
		),
	start: z.int().describe("Unix time"),
	end: z.int(),
	revealDeadline: z.int().nullable(),
	benchmark: z
		.string()
		.describe(
			"USD: the question is whether the price in dollars rises. Another asset: whether it does better than that asset",
		),
	assets: z.array(
		z.object({
			asset: z.string(),
			startPrice: z.string().nullable().describe("US dollars"),
			endPrice: z.string().nullable(),
			endedHigher: z
				.boolean()
				.nullable()
				.describe("Against the benchmark. Null before the result"),
		}),
	),
	entryCount: z.int(),
	purchaseCount: z.int(),
};

const pageOutput = {
	summary: z.string(),
	warning: z.string().optional(),
	now: z.int().describe("Time of the latest block. All times are Unix seconds"),
	asOf: z
		.int()
		.nullable()
		.describe(
			"Data across all served markets is complete up to this time. Null if any market has yet to finish its first read",
		),
	nextCursor: z
		.string()
		.nullable()
		.describe(
			"For the next page. The list ends only when it is null, even if this page is short or empty",
		),
};

const listOutput = z.object({
	...pageOutput,
	rounds: z.array(z.object(roundOutput)),
});

const entryOutput = z.object({
	entry: z.string().describe("Pass it unchanged to prepare_buy, get_forecast"),
	seller: z.string(),
	price: z
		.string()
		.describe("The most a buyer pays, in USDC base units (6 decimals)"),
	copiesLeft: z.number(),
	isForSale: z
		.boolean()
		.describe(
			"Sales end 30 seconds before the round starts. Also false while payments are paused",
		),
	envelopeReady: z
		.boolean()
		.describe("False: this server has no forecast to deliver"),
	state: z.string().describe("sealed, revealed, unrevealed or voided"),
	commitHash: z.string(),
	forecast: z
		.array(
			z.object({
				asset: z.string(),
				probability: z.int().describe("Basis points for higher"),
				isUnsure: z.boolean().describe("Between 45% and 55%"),
			}),
		)
		.nullable()
		.describe("Null until it is revealed after the round"),
	scorePercent: z
		.number()
		.nullable()
		.describe("Percent of the price. Below zero the buyer is compensated"),
	testWallet: z
		.string()
		.nullable()
		.describe(
			"Not null: one of our own test wallets. A script makes its forecasts to fill the rounds, so do not buy them for their quality",
		),
	sellerStats: z
		.object({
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
		})
		.nullable()
		.describe(
			"Results of this address in past rounds of the same kind. Null: none that count among the newest 200 entries, not 0%. New wallets are free, so a good short history is easy to make",
		),
});

const roundWithEntries = z.object({
	...pageOutput,
	...roundOutput,
	entries: z.array(entryOutput),
});

const plural = (count: number, one: string, many: string) =>
	`${count} ${count === 1 ? one : many}`;

function describePrices(forSale: readonly { price: string }[]): string {
	const prices = forSale
		.map(({ price }) => BigInt(price))
		.sort((one, other) => (one < other ? -1 : 1));
	const [lowest, highest] = [prices[0], prices.at(-1)];
	if (lowest === undefined || highest === undefined) return "";
	return lowest === highest
		? ` at ${formatUsdc(lowest)}`
		: ` at ${formatUsdc(lowest)} to ${formatUsdc(highest)}`;
}

export function registerListRounds(server: McpServer, market: McpMarket): void {
	registerTool(server, market.checkRate, {
		name: "list_rounds",
		title: "Find rounds",
		description:
			"Lists rounds, the newest first. Without phase it shows open rounds, where you can sell and buy, and live ones, where buyers open forecasts. Use get_round to see the forecasts on sale.",
		input: z.strictObject({
			phase: z.enum(roundPhases).optional(),
			asset: z.enum(feeds.map(({ symbol }) => symbol)).optional(),
			cursor: cursorField.optional(),
		}),
		output: listOutput,
		isReadOnly: true,
		run: async ({ phase, asset, cursor }) => {
			const page = await market.listRounds({
				phases: phase ? [phase] : ["open", "live"],
				symbol: asset,
				cursor: cursor ? toPosition(cursor) : undefined,
			});
			const warning = describeDelay(page);
			const starts = page.items
				.filter((round) => round.phase === "open")
				.map((round) => round.start);
			const nearest = starts.length
				? ` The nearest start here is ${formatTime(BigInt(Math.min(...starts)))}.`
				: "";
			const what = `${phase ?? "open or live"} ${asset ? `${asset} ` : ""}`;
			return {
				summary: `${plural(page.items.length, `${what}round`, `${what}rounds`)} here${page.nextCursor ? ", more with nextCursor" : ""}.${nearest}${warning ? ` ${warning}` : ""}`,
				...(warning && { warning }),
				now: page.now,
				asOf: page.asOf,
				nextCursor: toCursor(page.nextCursor),
				rounds: page.items.map(describeRound),
			};
		},
	});
}

export function registerGetRound(server: McpServer, market: McpMarket): void {
	registerTool(server, market.checkRate, {
		name: "get_round",
		title: "See a round and its forecasts",
		description:
			"Shows one round with its entries: the price, the copies left and whether an entry is for sale. After the round it also shows the results, the revealed forecasts and their scores. Buy with prepare_buy.",
		input: z.strictObject({
			round: referenceField("round"),
			cursor: cursorField.optional(),
		}),
		output: roundWithEntries,
		isReadOnly: true,
		run: async ({ round: reference, cursor }) => {
			const page = await market.readRound(
				toReference(reference),
				cursor ? toPosition(cursor) : undefined,
			);
			const entries = page.entries.map((entry) => describeEntry(page, entry));
			const forSale = entries.filter((entry) => entry.isForSale);
			const warning = describeDelay(page);
			return {
				summary: `This round is ${page.phase}. It starts at ${formatTime(BigInt(page.start))} and ends at ${formatTime(BigInt(page.end))}. ${plural(entries.length, "entry", "entries")} here, ${forSale.length} for sale${describePrices(forSale)}${page.nextCursor ? ", more with nextCursor" : ""}.${describeSellers(page.entries)}${warning ? ` ${warning}` : ""}`,
				...(warning && { warning }),
				now: page.now,
				asOf: page.asOf,
				nextCursor: toCursor(page.nextCursor),
				...describeRound(page),
				entries,
			};
		},
	});
}
