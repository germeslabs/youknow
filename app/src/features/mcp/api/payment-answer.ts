import { z } from "zod";
import { formatReference, type PaymentResult } from "../domain/market";
import { formatTime } from "../domain/money";

/** The fields that both steps of `prepare_buy` and `prepare_commit` have in common. */
export const paymentOutput = {
	state: z
		.enum(["sign", "queued", "sent", "done", "failed"])
		.describe(
			"sign: sign typedData and call again. queued or sent: repeat the same call. done or failed: finished",
		),
	summary: z.string(),
	entry: z.string().nullable(),
	now: z
		.int()
		.optional()
		.describe("Time of the latest block. Missing once the payment is signed"),
	txHash: z.string().nullable().optional(),
	reason: z.string().nullable().optional().describe("Why it failed"),
	orderId: z.string().optional(),
	expiresAt: z
		.int()
		.optional()
		.describe("Sign and call again before this Unix time"),
	typedData: z
		.object({
			domain: z.object({
				name: z.string(),
				version: z.string(),
				chainId: z.int(),
				verifyingContract: z.string(),
			}),
			types: z.record(
				z.string(),
				z.array(z.object({ name: z.string(), type: z.string() })).readonly(),
			),
			primaryType: z.string(),
			message: z.record(z.string(), z.string()),
		})
		.optional()
		.describe("EIP-712 data for your wallet. Sign it unchanged"),
};

/** The USDC of Circle in Base Sepolia. A constant, so that a wrong address in our settings cannot confirm itself. */
const BASE_SEPOLIA_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

/** The same for a sale and a purchase: the signature is good only for this token in this network. */
export const domainCheck = `typedData.domain.chainId is 84532 (Base Sepolia), the first part of the reference you sent, and typedData.domain.verifyingContract is ${BASE_SEPOLIA_USDC}, the USDC of that network.`;

/** Said before every signature. The reason is among the known limits in contract.md. */
export const walletLimit =
	"Do not sign with a wallet whose signatures expire, such as a session key: a payment that goes wrong might never be returned to it.";

const doneText = {
	buy: "You bought the forecast. Call get_forecast with this entry to open it after the round starts.",
	commit:
		"Your forecast is in the market. It is revealed and paid out after the round without another call.",
};

export function describePayment(payment: PaymentResult) {
	const { kind, state, entry, opensAt, signatureEndsAt, txHash, reason } =
		payment;
	const summary = {
		done: `${doneText[kind]}${opensAt === null ? "" : ` It starts at ${formatTime(opensAt)}.`}`,
		failed: `The payment failed and will not be tried again. Reason: ${reason ?? "unknown"}. Do not start a new order yet: until ${formatTime(signatureEndsAt)} the old signature could still move your USDC. After that time repeat this call and look at your USDC balance. If the money left your wallet, do not pay again: it is at the market, and a person returns it.`,
		queued:
			"The payment is accepted and waits to be sent. Repeat the same call to see the result. You are not charged twice.",
		sent: "The payment is on its way. Repeat the same call to see the result. You are not charged twice.",
	}[state];
	return {
		state,
		summary,
		entry: entry && formatReference(entry),
		...(opensAt !== null && { opensAt: Number(opensAt) }),
		txHash,
		reason,
	};
}
