import { z } from "zod";
import { refuseOtherSites } from "#/platform/http/cross-site";
import { toErrorResponse } from "#/platform/http/error-response";
import {
	addressSchema,
	bytes32Schema,
	chainIdSchema,
	idSchema,
	parseBody,
	parseInput,
} from "#/platform/http/parse";
import type { CheckRate } from "#/platform/http/rate-limit";
import type { Authorization, Order, Quote } from "../domain/order";
import type { Payment } from "../domain/payment";
import {
	PAYMENT_REQUIRED,
	PAYMENT_RESPONSE,
	readAuthorization,
	signingAdvice,
	toPaymentRequired,
	toPaymentResponse,
} from "./x402";

export type PayOrderDeps = {
	checkRate: CheckRate;
	quoteOrder: (order: Order) => Promise<Quote>;
	acceptPayment: (
		order: Order,
		authorization: Authorization,
	) => Promise<Payment>;
	waitForPayment: (payment: Payment) => Promise<Payment>;
};

/** 39 digits hold every amount of the contract. Its own rules are checked later. */
const amountSchema = z
	.string()
	.regex(/^\d{1,39}$/)
	.transform((value) => BigInt(value));

const entryParams = z.object({
	chainId: chainIdSchema,
	market: addressSchema,
	roundId: idSchema,
});
const entryBody = z.object({
	commitHash: bytes32Schema,
	price: amountSchema,
	collateral: amountSchema,
});
const purchaseParams = z.object({
	chainId: chainIdSchema,
	market: addressSchema,
	entryId: idSchema,
});

/** Next gives the parts of the address as a promise. */
type Params = Promise<unknown>;

export function payForEntry(
	deps: PayOrderDeps,
	request: Request,
	params: Params,
): Promise<Response> {
	return payOrder(deps, request, async () => ({
		kind: "commit",
		...parseInput(entryParams, await params),
		...(await parseBody(request, entryBody)),
	}));
}

export function payForCopy(
	deps: PayOrderDeps,
	request: Request,
	params: Params,
): Promise<Response> {
	return payOrder(deps, request, async () => {
		// There is no body to parse here, so this check does not come with it.
		refuseOtherSites(request);
		return { kind: "buy", ...parseInput(purchaseParams, await params) };
	});
}

async function payOrder(
	{ checkRate, quoteOrder, acceptPayment, waitForPayment }: PayOrderDeps,
	request: Request,
	readOrder: () => Promise<Order>,
): Promise<Response> {
	try {
		checkRate(request.headers, "write");
		const order = await readOrder();
		const authorization = readAuthorization(request.headers);
		if (!authorization) {
			const quote = await quoteOrder(order);
			return Response.json(
				{
					error: {
						code: "payments.required",
						message: `Sign the payment described in the header ${PAYMENT_REQUIRED} and repeat the request. ${signingAdvice(order)}`,
					},
				},
				{
					status: 402,
					headers: {
						[PAYMENT_REQUIRED]: toPaymentRequired(quote, publicUrl(request)),
						"Cache-Control": "no-store",
					},
				},
			);
		}
		const payment = await waitForPayment(
			await acceptPayment(order, authorization),
		);
		const settled = toPaymentResponse(
			payment,
			order.chainId,
			authorization.from,
		);
		return Response.json(payment, {
			status: statusOf(payment),
			headers: {
				...(settled ? { [PAYMENT_RESPONSE]: settled } : {}),
				"Cache-Control": "no-store",
			},
		});
	} catch (error) {
		return toErrorResponse(error);
	}
}

function statusOf({ state }: Payment): number {
	if (state === "done") return 200;
	return state === "failed" ? 402 : 202;
}

/** Behind nginx the server sees its own local address, so the public one comes from the headers. */
function publicUrl(request: Request): string {
	const url = new URL(request.url);
	const host = request.headers.get("host") ?? url.host;
	const protocol =
		request.headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1);
	return `${protocol}://${host}${url.pathname}`;
}
