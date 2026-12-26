import type { McpServer } from "@modelcontextprotocol/server";
import { hashForecast, openForecastMessage } from "@youknow/shared";
import { z } from "zod";
import { forbidden, unavailable } from "#/core/errors/app-error";
import { describeForecast } from "../domain/forecast";
import { formatReference, type McpMarket } from "../domain/market";
import { formatTime } from "../domain/money";
import {
	addressField,
	pickStep,
	referenceField,
	signatureField,
	toHex,
	toReference,
} from "./fields";
import { registerTool } from "./register-tool";

/** The server accepts 300. The rest is for a node that is behind when the signature arrives. */
const SIGNATURE_SECONDS = 240;

const output = z.object({
	state: z
		.enum(["wait", "sign", "open"])
		.describe(
			"wait: repeat after retryAfterSeconds. sign: sign message and call again. open: the forecast is here",
		),
	summary: z.string(),
	entry: z.string(),
	now: z.int().describe("Time of the latest block"),
	opensAt: z.int().optional(),
	retryAfterSeconds: z.int().optional(),
	message: z
		.string()
		.optional()
		.describe("Sign exactly this text with personal_sign"),
	expiresAt: z.int().optional().describe("Send it back with the signature"),
	forecast: z
		.array(
			z.object({
				asset: z.string(),
				probability: z
					.int()
					.describe(
						"Basis points that the price ends higher than it started, or, if the round has another benchmark than USD, that the asset does better than it",
					),
				isUnsure: z.boolean().describe("Between 45% and 55%: no firm opinion"),
			}),
		)
		.optional(),
	proof: z
		.object({
			roundId: z.string(),
			seller: z.string(),
			probs: z.array(z.int()),
			salt: z.string(),
			commitHash: z.string(),
		})
		.optional()
		.describe("To check that the seller did not change the forecast"),
});

export function registerGetForecast(
	server: McpServer,
	market: McpMarket,
): void {
	registerTool(server, market.checkRate, {
		name: "get_forecast",
		title: "Open a bought forecast",
		description:
			"Opens a forecast you bought, after its round has started, in two calls. First send entry and buyer: you get a text. Sign it with the buyer's wallet (personal_sign). Then send entry, buyer, expiresAt and signature. It costs nothing.",
		input: z.strictObject({
			entry: referenceField("entry"),
			buyer: addressField.describe("The wallet that bought the forecast"),
			expiresAt: z
				.int()
				.positive()
				.optional()
				.describe("From the first call, unchanged"),
			signature: signatureField.optional(),
		}),
		output,
		isReadOnly: true,
		run: async (input) => {
			const picked = pickStep(
				input,
				["entry", "buyer"],
				["entry", "buyer", "expiresAt", "signature"],
			);
			const entry = toReference(picked.fields.entry);
			const buyer = toHex(picked.fields.buyer);
			const purchase = await market.describePurchase(entry, buyer);
			if (!purchase.hasBought)
				throw forbidden(
					"This wallet has not bought this entry. If it did so a moment ago, repeat in a few seconds",
					"envelopes.not_bought",
				);

			const name = formatReference(entry);
			const { start, now, assets, commitHash } = purchase;
			if (now < start)
				return {
					state: "wait" as const,
					summary: `The forecast opens when the round starts, at ${formatTime(start)}.`,
					entry: name,
					now: Number(now),
					opensAt: Number(start),
					retryAfterSeconds: Number(start - now),
				};

			if (picked.step === 1) {
				const expiresAt = Number(now) + SIGNATURE_SECONDS;
				return {
					state: "sign" as const,
					summary:
						"Sign the message with the buyer's wallet and send it back within 4 minutes. It moves no money.",
					entry: name,
					now: Number(now),
					message: openForecastMessage({
						chainId: entry.chainId,
						market: entry.market,
						entryId: entry.id,
						buyer,
						expiresAt,
					}),
					expiresAt,
				};
			}

			const { probs, salt } = await market.openForecast({
				entry,
				buyer,
				expiresAt: picked.fields.expiresAt,
				signature: toHex(picked.fields.signature),
			});
			// A second read opened it. After a reorganization in between it can be the forecast of another entry.
			if (hashForecast({ ...purchase, probs, salt }) !== commitHash)
				throw unavailable(
					"The blockchain has just changed. Repeat the same request in a few seconds",
					"chain.behind",
				);
			return {
				state: "open" as const,
				summary:
					"This is the seller's opinion, not a promise. To check it yourself, compare commitHash from the contract with keccak256(abi.encode(uint256 roundId, address seller, uint16[] probs, bytes32 salt)).",
				entry: name,
				now: Number(now),
				forecast: describeForecast(assets, probs),
				proof: {
					roundId: String(purchase.roundId),
					seller: purchase.seller,
					probs: [...probs],
					salt,
					commitHash,
				},
			};
		},
	});
}
