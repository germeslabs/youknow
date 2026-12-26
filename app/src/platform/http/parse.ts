import { z } from "zod";
import { validation } from "#/core/errors/app-error";

const hex = (bytes: number) =>
	z
		.string()
		.regex(new RegExp(`^0x[0-9a-fA-F]{${bytes * 2}}$`))
		.transform((value) => value.toLowerCase() as `0x${string}`);

export const addressSchema = hex(20);
export const bytes32Schema = hex(32);
/** Ids of rounds and entries start at 1. In JSON and in addresses they are decimal strings. */
export const idSchema = z
	.string()
	.regex(/^[1-9]\d{0,17}$/)
	.transform((value) => BigInt(value));

/** Reads the body of a request. The error names the wrong fields and never repeats a value: it may be a secret. */
export async function parseBody<Schema extends z.ZodType>(
	request: Request,
	schema: Schema,
): Promise<z.output<Schema>> {
	const body = await request.json().catch(() => {
		throw validation("The body is not valid JSON", "request.not_json");
	});
	const parsed = schema.safeParse(body);
	if (parsed.success) return parsed.data;
	const fields = parsed.error.issues.map((issue) => issue.path.join("."));
	throw validation(
		`Missing or wrong: ${[...new Set(fields)].join(", ") || "body"}`,
		"request.wrong_fields",
	);
}
