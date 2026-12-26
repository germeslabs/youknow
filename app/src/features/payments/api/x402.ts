import { commitNonce } from "@youknow/shared";
import { z } from "zod";
import { validation } from "#/core/errors/app-error";
import {
	addressSchema,
	bytes32Schema,
	parseInput,
} from "#/platform/http/parse";
import {
	type Authorization,
	type Order,
	type Quote,
	usdcDomain,
} from "../domain/order";
import type { Payment } from "../domain/payment";

/** Headers of x402 version 2. Each holds JSON in base64. */
export const PAYMENT_REQUIRED = "PAYMENT-REQUIRED";
export const PAYMENT_SIGNATURE = "PAYMENT-SIGNATURE";
export const PAYMENT_RESPONSE = "PAYMENT-RESPONSE";

const uintSchema = z
	.string()
	.regex(/^\d{1,78}$/)
	.transform((value) => BigInt(value));

const payloadSchema = z.object({
	x402Version: z.literal(2),
	payload: z.object({
		authorization: z.object({
			from: addressSchema,
			to: addressSchema,
			value: uintSchema,
			validAfter: uintSchema,
			validBefore: uintSchema,
			nonce: bytes32Schema,
		}),
		signature: z
			.string()
			.regex(/^0x([0-9a-fA-F]{2})+$/)
			.transform((value) => value as `0x${string}`),
	}),
});

/** Undefined when the request has no payment. What the client says it accepted is not used: the signature counts. */
export function readAuthorization(headers: Headers): Authorization | undefined {
	const header = headers.get(PAYMENT_SIGNATURE);
	if (header === null) return undefined;
	const { payload } = parseInput(
		payloadSchema,
		decode(header),
		"payments.wrong_header",
	);
	return { ...payload.authorization, signature: payload.signature };
}

/** Such a wallet rejects its own signature later, and the contract then cannot return a payment that went past it. */
const WALLET_WARNING =
	"Do not pay from a smart wallet whose signature expires, such as one with a temporary session key: if somebody intercepts the payment, it cannot be returned. Ordinary wallets and smart wallets with a permanent owner key are fine.";

/** What a client has to know before it signs. An ordinary x402 client signs a random nonce, which is wrong for an entry. */
export function signingAdvice(order: Order): string {
	return order.kind === "commit"
		? `The nonce must be commitNonceOf(roundId, commitHash, price, collateral) of the market. Compute it yourself, extra.commitNonce is only to compare. ${WALLET_WARNING}`
		: WALLET_WARNING;
}

export function toPaymentRequired(quote: Quote, url: string): string {
	return encode({
		x402Version: 2,
		error: "Payment is required",
		resource: {
			url,
			description: `${
				quote.order.kind === "commit"
					? "Collateral for a forecast"
					: "One copy of a forecast"
			}. ${signingAdvice(quote.order)}`,
			mimeType: "application/json",
		},
		accepts: [
			{
				scheme: "exact",
				network: `eip155:${quote.order.chainId}`,
				amount: String(quote.amount),
				asset: quote.usdc,
				payTo: quote.payTo,
				maxTimeoutSeconds: Number(quote.validUntil - quote.now),
				extra: {
					...usdcDomain,
					// For a seller's client to compare with its own result: the contract takes no other nonce for this entry.
					...(quote.order.kind === "commit"
						? { commitNonce: commitNonce(quote.order) }
						: {}),
				},
			},
		],
	});
}

/** Undefined while the payment is on its way, and when nothing was paid through this server. */
export function toPaymentResponse(
	{ state, txHash, reason, paymentId }: Payment,
	chainId: number,
	payer: string,
): string | undefined {
	if (paymentId === null || (state !== "done" && state !== "failed"))
		return undefined;
	return encode({
		success: state === "done",
		...(state === "failed" ? { errorReason: reason ?? "unknown" } : {}),
		payer,
		transaction: txHash ?? "",
		network: `eip155:${chainId}`,
	});
}

function encode(value: unknown): string {
	return Buffer.from(JSON.stringify(value)).toString("base64");
}

function decode(header: string): unknown {
	try {
		return JSON.parse(Buffer.from(header, "base64").toString("utf8"));
	} catch {
		// Without the original error: its text repeats a part of the header.
		throw validation(
			`${PAYMENT_SIGNATURE} is not JSON in base64`,
			"payments.wrong_header",
		);
	}
}
