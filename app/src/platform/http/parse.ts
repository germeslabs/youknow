import { z } from "zod";
import { validation } from "#/core/errors/app-error";
import { refuseOtherSites, requireJson } from "./cross-site";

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

/** Longer than 65 bytes for a smart wallet. */
export const signatureSchema = z
	.string()
	.regex(/^0x([0-9a-fA-F]{2})+$/)
	.transform((value) => value as `0x${string}`);
/** A chain id in an address. */
export const chainIdSchema = z
	.string()
	.regex(/^[1-9]\d{0,9}$/)
	.transform(Number);

/** The error names the wrong fields and never repeats a value: it may be a secret. */
export function parseInput<Schema extends z.ZodType>(
	schema: Schema,
	input: unknown,
	code = "request.wrong_fields",
): z.output<Schema> {
	const parsed = schema.safeParse(input);
	if (parsed.success) return parsed.data;
	const fields = parsed.error.issues.map((issue) => issue.path.join("."));
	throw validation(
		`Missing or wrong: ${[...new Set(fields)].filter(Boolean).join(", ") || "input"}`,
		code,
	);
}

export async function parseBody<Schema extends z.ZodType>(
	request: Request,
	schema: Schema,
): Promise<z.output<Schema>> {
	refuseOtherSites(request);
	requireJson(request);
	const body = await request.json().catch(() => {
		throw validation("The body is not valid JSON", "request.not_json");
	});
	return parseInput(schema, body);
}
