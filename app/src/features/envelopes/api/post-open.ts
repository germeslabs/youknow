import type { Envelope } from "@youknow/shared";
import { z } from "zod";
import { toErrorResponse } from "#/platform/http/error-response";
import {
	addressSchema,
	chainIdSchema,
	idSchema,
	parseBody,
	parseInput,
	signatureSchema,
} from "#/platform/http/parse";
import type { CheckRate } from "#/platform/http/rate-limit";
import type { OpenRequest } from "../domain/envelope";

const paramsSchema = z.object({
	chainId: chainIdSchema,
	market: addressSchema,
	entryId: idSchema,
});
const bodySchema = z.object({
	buyer: addressSchema,
	expiresAt: z.int().positive(),
	signature: signatureSchema,
});

export async function postOpen(
	deps: {
		checkRate: CheckRate;
		openForecast: (request: OpenRequest) => Promise<Envelope>;
	},
	request: Request,
	params: Promise<unknown>,
): Promise<Response> {
	try {
		deps.checkRate(request.headers, "read");
		const { chainId, market, roundId, seller, probs, salt } =
			await deps.openForecast({
				...parseInput(paramsSchema, await params),
				...(await parseBody(request, bodySchema)),
			});
		return Response.json(
			{ chainId, market, roundId: String(roundId), seller, probs, salt },
			{ headers: { "Cache-Control": "no-store" } },
		);
	} catch (error) {
		return toErrorResponse(error);
	}
}
