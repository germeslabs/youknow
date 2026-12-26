import { z } from "zod";
import { toErrorResponse } from "#/platform/http/error-response";
import { parseInput } from "#/platform/http/parse";
import type { CheckRate } from "#/platform/http/rate-limit";
import type { Payment } from "../domain/payment";

const paramsSchema = z.object({ paymentId: z.string().min(1).max(100) });

export async function readPayment(
	deps: {
		checkRate: CheckRate;
		getPayment: (paymentId: string) => Promise<Payment>;
	},
	request: Request,
	params: Promise<unknown>,
): Promise<Response> {
	try {
		deps.checkRate(request.headers, "read");
		const { paymentId } = parseInput(paramsSchema, await params);
		return Response.json(await deps.getPayment(paymentId), {
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		return toErrorResponse(error);
	}
}
