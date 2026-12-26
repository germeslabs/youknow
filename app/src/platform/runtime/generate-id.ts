import { randomUUID } from "node:crypto";
import type { GenerateIdFn } from "#/core/ports/id-generator";

export const generateId: GenerateIdFn = (prefix) =>
	`${prefix}_${randomUUID().replaceAll("-", "")}`;
