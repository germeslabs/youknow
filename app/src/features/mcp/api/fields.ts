import { z } from "zod";
import { validation } from "#/core/errors/app-error";
import type { Reference } from "../domain/market";
import type { Position } from "../domain/round";

const referencePattern = /^[1-9]\d{0,9}\/0x[0-9a-fA-F]{40}\/[1-9]\d{0,17}$/;
const addressPattern = /^0x[0-9a-fA-F]{40}$/;

/** An id with its chain and market in one string, so that a model copies one value. */
export const referenceField = (what: "entry" | "round") =>
	z
		.string()
		.regex(referencePattern, `Copy the whole ${what} from another tool`)
		.describe(`The ${what} as other tools return it: chainId/market/number`);

export const addressField = z
	.string()
	.regex(addressPattern, "A wallet address: 0x and 40 hexadecimal digits");

export const signatureField = z
	.string()
	.regex(/^0x([0-9a-fA-F]{2})+$/, "A signature: 0x and hexadecimal digits")
	.max(20_000)
	.describe("The signature from your wallet");

export const orderIdField = z
	.string()
	.max(100)
	.describe("The orderId from the first call");

export const cursorField = z
	.string()
	.regex(/^\d{1,15}-\d{1,9}$/, "Copy nextCursor from the page before")
	.describe("nextCursor of the page before");

export function toPosition(cursor: string): Position {
	const [block, logIndex] = cursor.split("-").map(Number);
	return { block: block ?? 0, logIndex: logIndex ?? 0 };
}

export const toCursor = (position: Position | null) =>
	position && `${position.block}-${position.logIndex}`;

export function toReference(text: string): Reference {
	const [chainId, market, id] = text.split("/");
	return {
		chainId: Number(chainId),
		market: String(market).toLowerCase() as `0x${string}`,
		id: BigInt(id ?? 0),
	};
}

export const toHex = (text: string) => text.toLowerCase() as `0x${string}`;

/**
 * A tool with two steps takes all fields of exactly one of them. JSON Schema can say this only with `oneOf`, which many
 * clients do not support, so the check is here. The first step may also have `optional` fields. The error names fields
 * and never repeats a value.
 */
export function pickStep<
	Input extends object,
	First extends keyof Input & string,
	Second extends keyof Input & string,
	Optional extends keyof Input & string = never,
>(
	input: Input,
	first: readonly First[],
	second: readonly Second[],
	optional: readonly Optional[] = [],
):
	| { step: 1; fields: Required<Pick<Input, First>> & Pick<Input, Optional> }
	| { step: 2; fields: Required<Pick<Input, Second>> } {
	const given = Object.keys(input).filter(
		(key) => input[key as keyof Input] !== undefined,
	);
	const matches = (needed: readonly string[], allowed: readonly string[]) =>
		needed.every((field) => given.includes(field)) &&
		given.every((field) => needed.includes(field) || allowed.includes(field));
	if (matches(first, optional))
		return {
			step: 1,
			fields: input as Required<Pick<Input, First>> & Pick<Input, Optional>,
		};
	if (matches(second, []))
		return { step: 2, fields: input as Required<Pick<Input, Second>> };
	const extra = optional.length ? ` (optional: ${optional.join(", ")})` : "";
	throw validation(
		`Send either ${first.join(", ")}${extra} to start, or ${second.join(", ")} to finish. You sent: ${given.join(", ") || "nothing"}`,
		"request.wrong_fields",
	);
}
