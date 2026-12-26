import { z } from "zod";
import { toErrorResponse } from "#/platform/http/error-response";
import {
	addressSchema,
	chainIdSchema,
	idSchema,
	parseInput,
} from "#/platform/http/parse";
import type { CheckRate } from "#/platform/http/rate-limit";
import type { PriceSeries } from "../domain/series";

const roundParams = z.object({
	chainId: chainIdSchema,
	market: addressSchema,
	roundId: idSchema,
});

export async function getRoundPrices(
	{
		checkRate,
		readRoundPrices,
	}: {
		checkRate: CheckRate;
		readRoundPrices: (id: z.output<typeof roundParams>) => Promise<PriceSeries>;
	},
	request: Request,
	params: Promise<unknown>,
): Promise<Response> {
	try {
		checkRate(request.headers, "read");
		const prices = await readRoundPrices(parseInput(roundParams, await params));
		return Response.json(prices, { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		return toErrorResponse(error);
	}
}
