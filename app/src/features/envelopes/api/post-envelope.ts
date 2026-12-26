import { z } from "zod";
import { toErrorResponse } from "#/platform/http/error-response";
import {
	addressSchema,
	bytes32Schema,
	idSchema,
	parseBody,
} from "#/platform/http/parse";
import type { StoredEnvelope } from "../domain/envelope";
import type { SubmitEnvelopeInput } from "../usecases/submit-envelope";

/** The contract accepts any `uint16` and clips it to 20-80% itself. */
const probabilitySchema = z.int().min(0).max(65_535);

const bodySchema = z.object({
	chainId: z.int().positive(),
	market: addressSchema,
	roundId: idSchema,
	seller: addressSchema,
	probs: z.array(probabilitySchema).min(1).max(16),
	salt: bytes32Schema,
});

export async function postEnvelope(
	submit: (input: SubmitEnvelopeInput) => Promise<StoredEnvelope>,
	request: Request,
): Promise<Response> {
	try {
		const { commitHash } = await submit(await parseBody(request, bodySchema));
		return Response.json({ commitHash });
	} catch (error) {
		return toErrorResponse(error);
	}
}
