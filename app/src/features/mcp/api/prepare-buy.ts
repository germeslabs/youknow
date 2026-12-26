import type { McpServer } from "@modelcontextprotocol/server";
import { COMMIT_NONCE_TAG } from "@youknow/shared";
import { z } from "zod";
import { formatReference, type McpMarket } from "../domain/market";
import { formatTime, formatUsdc, largestRefunds } from "../domain/money";
import {
	addressField,
	orderIdField,
	pickStep,
	referenceField,
	signatureField,
	toHex,
	toReference,
} from "./fields";
import { describePayment, paymentOutput, walletLimit } from "./payment-answer";
import { registerTool } from "./register-tool";

const output = z.object({
	...paymentOutput,
	price: z
		.string()
		.optional()
		.describe("The most you can pay, in USDC base units (6 decimals)"),
	check: z
		.array(z.string())
		.optional()
		.describe("What to compare yourself before signing. Refuse if it differs"),
	now: z
		.int()
		.optional()
		.describe("Time of the latest block. Missing once the payment is signed"),
	largestRefundAfterMiss: z.string().optional(),
	refundIfNotRevealed: z.string().optional(),
	opensAt: z
		.int()
		.optional()
		.describe("Unix time when the round starts and the forecast can be opened"),
});

/** The nonce is our choice, and the check protects the buyer from us: see contract.md, section 9. */
const check = [
	`typedData.message.nonce must not start with ${COMMIT_NONCE_TAG}: such a payment is for selling a forecast, not for buying one.`,
	"typedData.message.to must be the market, the second part of entry, and typedData.message.from your wallet.",
	"typedData.message.value must be the price of the entry.",
	"If anything differs, do not sign.",
];

export function registerPrepareBuy(server: McpServer, market: McpMarket): void {
	registerTool(server, market.checkRate, {
		name: "prepare_buy",
		title: "Buy a forecast",
		description:
			"Buys one copy of a sealed forecast, in two calls. First send entry and buyer: you get the price, the risk and typedData. Compare typedData with check, then sign it with the buyer's wallet. Then send orderId and signature: this spends the USDC. Repeating the second call is safe and shows the result.",
		input: z.strictObject({
			entry: referenceField("entry").optional(),
			buyer: addressField.optional().describe("The wallet that signs and pays"),
			orderId: orderIdField.optional(),
			signature: signatureField.optional(),
		}),
		output,
		isReadOnly: false,
		run: async (input) => {
			const picked = pickStep(
				input,
				["entry", "buyer"],
				["orderId", "signature"],
			);
			if (picked.step === 2) {
				const { orderId, signature } = picked.fields;
				return describePayment(
					await market.submitOrder("buy", orderId, toHex(signature)),
				);
			}

			const entry = toReference(picked.fields.entry);
			const buyer = toHex(picked.fields.buyer);
			const { hasBought, start, now } = await market.describePurchase(
				entry,
				buyer,
			);
			if (hasBought)
				return {
					state: "done" as const,
					summary:
						"This wallet already has a copy of this forecast. There is nothing to pay.",
					entry: formatReference(entry),
					opensAt: Number(start),
					now: Number(now),
				};
			const order = await market.prepareBuy(entry, buyer);
			const refunds = largestRefunds(order.price);
			return {
				state: "sign" as const,
				summary: `You pay ${formatUsdc(order.price)} now and get back the part the forecast does not earn. After a confident miss you get back up to ${formatUsdc(refunds.afterMiss)}, and ${formatUsdc(refunds.ifNotRevealed)} if it is not revealed in time. The round starts at ${formatTime(start)}. Do what check says, then sign before ${formatTime(order.expiresAt)}. ${walletLimit}`,
				entry: formatReference(entry),
				orderId: order.orderId,
				expiresAt: Number(order.expiresAt),
				typedData: order.typedData,
				check,
				price: String(order.price),
				largestRefundAfterMiss: String(refunds.afterMiss),
				refundIfNotRevealed: String(refunds.ifNotRevealed),
				opensAt: Number(start),
				now: Number(now),
			};
		},
	});
}
