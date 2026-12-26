import type { McpServer } from "@modelcontextprotocol/server";
import {
	COMMIT_NONCE_TAG,
	MAX_PROBABILITY,
	MIN_PROBABILITY,
	PRICE_STEP,
} from "@youknow/shared";
import { z } from "zod";
import { conflict, validation } from "#/core/errors/app-error";
import { assetName, isUnsure, orderProbabilities } from "../domain/forecast";
import { formatReference, type McpMarket } from "../domain/market";
import {
	collateralFor,
	formatTime,
	formatUsdc,
	largestRefunds,
} from "../domain/money";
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

const DEFAULT_PRICE = "1000000";
const DEFAULT_COPIES = 3;

const range = `Basis points from ${MIN_PROBABILITY} to ${MAX_PROBABILITY}: 62% is 6200`;

const priceField = z
	.string()
	.regex(/^[1-9]\d{0,14}$/, "USDC base units as a string: 1 USDC is 1000000")
	// In a pipe, because a refinement also runs after a failed pattern and BigInt("1.5") throws.
	.pipe(
		z
			.string()
			.refine(
				(price) => BigInt(price) % PRICE_STEP === 0n,
				`A multiple of ${PRICE_STEP} base units: 1 USDC is 1000000`,
			),
	)
	.describe(
		`The most one buyer pays, in USDC base units (6 decimals). Default ${DEFAULT_PRICE}, which is 1 USDC`,
	);

const output = z.object({
	...paymentOutput,
	price: z.string().optional(),
	copies: z.int().optional(),
	collateral: z
		.string()
		.optional()
		.describe("What you lock now, in USDC base units"),
	largestLossAfterMiss: z
		.string()
		.optional()
		.describe("If all copies are sold and every asset is a confident miss"),
	lossIfNotRevealed: z.string().optional(),
	startsAt: z.int().optional().describe("Unix time when the round starts"),
	warning: z.string().optional(),
	check: z
		.array(z.string())
		.optional()
		.describe(
			"What to compute yourself before signing. Without it you trust this server",
		),
	envelope: z
		.object({
			round: z.string(),
			seller: z.string(),
			probs: z.array(z.int()),
			salt: z.string(),
			commitHash: z.string(),
		})
		.optional()
		.describe(
			"Your sealed forecast. Save it and show it to nobody before the round starts",
		),
});

/** A nonce taken from us unchecked protects nobody from us, so the agent gets the rules of contract.md, section 9. */
const check = [
	"envelope.probs are your probabilities in the order of the round, and envelope.seller is your wallet.",
	"envelope.commitHash = keccak256(abi.encode(uint256 roundId, address seller, uint16[] probs, bytes32 salt)). roundId is the last part of envelope.round.",
	`typedData.message.nonce = ${COMMIT_NONCE_TAG} followed by the first 24 bytes of keccak256(abi.encode(uint256 chainId, address market, uint256 roundId, bytes32 commitHash, uint256 price, uint256 collateral)). chainId and market are the first two parts of envelope.round.`,
	"typedData.message.to is that market, and typedData.message.value is the collateral.",
];

export function registerPrepareCommit(
	server: McpServer,
	market: McpMarket,
): void {
	registerTool(server, market.checkRate, {
		name: "prepare_commit",
		title: "Sell a forecast",
		description:
			"Puts your sealed forecast into a round before it starts, in two calls. First send round, seller and probabilities: you get the collateral, the risk, your envelope to save and typedData. Sign typedData with the seller's wallet. Then send orderId and signature: this locks the USDC. Repeating the second call is safe and shows the result. One forecast per round and wallet, and it cannot be changed.",
		input: z.strictObject({
			round: referenceField("round").optional(),
			seller: addressField
				.optional()
				.describe("The wallet that signs and locks the collateral"),
			probabilities: z
				.record(
					z.string().max(66),
					z.int(range).min(MIN_PROBABILITY, range).max(MAX_PROBABILITY, range),
				)
				.optional()
				.describe(
					'For every asset of the round, the probability in basis points that its price ends higher, such as {"ETH": 6200, "SOL": 4500}',
				),
			price: priceField.optional(),
			copies: z
				.int()
				.min(1)
				.max(1000)
				.optional()
				.describe(
					`How many buyers you can have. Default ${DEFAULT_COPIES}. Each copy locks 1.6 of the price`,
				),
			orderId: orderIdField.optional(),
			signature: signatureField.optional(),
		}),
		output,
		isReadOnly: false,
		run: async (input) => {
			const picked = pickStep(
				input,
				["round", "seller", "probabilities"],
				["orderId", "signature"],
				["price", "copies"],
			);
			if (picked.step === 2) {
				const { orderId, signature } = picked.fields;
				return describePayment(
					await market.submitOrder("commit", orderId, toHex(signature)),
				);
			}

			const { fields } = picked;
			const round = toReference(fields.round);
			const seller = toHex(fields.seller);
			const { assets, start, now, hasEntry } = await market.describeRound(
				round,
				seller,
			);
			if (hasEntry)
				throw conflict(
					"This wallet already has a forecast in this round, and it cannot be changed",
					"envelopes.already_committed",
				);
			const probs = orderProbabilities(assets, fields.probabilities);
			if (!probs)
				throw validation(
					`This round needs a probability for exactly these assets: ${assets.map(assetName).join(", ")}`,
					"envelopes.wrong_assets",
				);

			const price = BigInt(fields.price ?? DEFAULT_PRICE);
			const copies = fields.copies ?? DEFAULT_COPIES;
			const collateral = collateralFor(price, copies);
			const order = await market.prepareCommit({
				round,
				seller,
				probs,
				price,
				collateral,
			});
			const refunds = largestRefunds(price);
			const lossOf = (refund: bigint) => (refund - price) * BigInt(copies);
			const afterMiss = lossOf(refunds.afterMiss);
			const ifNotRevealed = lossOf(refunds.ifNotRevealed);
			const unsure = assets
				.filter((_, index) => isUnsure(probs[index] ?? 0))
				.map(assetName);
			return {
				state: "sign" as const,
				summary: `You lock ${formatUsdc(collateral)} to sell up to ${copies} copies at ${formatUsdc(price)} each. With all copies sold you lose at most ${formatUsdc(afterMiss)} after a confident miss, or ${formatUsdc(ifNotRevealed)} if the forecast is not revealed in time. The rest comes back after the round. If you can run code, do what check says before you sign. Save the envelope: without it only this server can reveal your forecast. The round starts at ${formatTime(start)}. Sign before ${formatTime(order.expiresAt)}. ${walletLimit}`,
				entry: null,
				orderId: order.orderId,
				expiresAt: Number(order.expiresAt),
				typedData: order.typedData,
				price: String(price),
				copies,
				collateral: String(collateral),
				largestLossAfterMiss: String(afterMiss),
				lossIfNotRevealed: String(ifNotRevealed),
				startsAt: Number(start),
				now: Number(now),
				check,
				...(unsure.length > 0 && {
					warning: `Between 45% and 55% a forecast has no firm opinion and earns almost nothing on average: ${unsure.join(", ")}`,
				}),
				envelope: {
					round: formatReference(round),
					seller,
					probs,
					salt: order.salt,
					commitHash: order.commitHash,
				},
			};
		},
	});
}
