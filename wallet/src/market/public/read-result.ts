import type { CallToolResult } from "@modelcontextprotocol/client";
import { z } from "zod";
import {
  type ErrorCode,
  ok,
  type publicTools,
  refuse,
  type Result,
  toolContracts,
  type ToolOutput,
} from "#/contracts/public";

export type PublicTool = (typeof publicTools)[number];

/** Codes from docs/specs/backend.md. The message of the market is dropped: the model reads only our own texts. */
const knownCodes: ReadonlyMap<string, ErrorCode> = new Map([
  ["rounds.unknown_round", "not_found"],
  ["rounds.unknown_market", "not_found"],
  ["requests.too_many", "rate_limited"],
  ["chain.unavailable", "chain_unavailable"],
  ["chain.behind", "chain_unavailable"],
]);

const errorFrame = z.object({
  error: z.object({
    code: z.string(),
    retryAfterSeconds: z.int().positive().max(86_400).optional().catch(undefined),
  }),
});

function parseJson(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return undefined;
  }
}

/** The order of keys means nothing, everything else must be the same. */
function isSameJson(one: unknown, other: unknown): boolean {
  if (typeof one !== "object" || typeof other !== "object" || !one || !other) return one === other;
  if (Array.isArray(one) !== Array.isArray(other)) return false;
  const [left, right] = [Object.entries(one), new Map(Object.entries(other))];
  return (
    left.length === right.size &&
    left.every(([key, value]) => right.has(key) && isSameJson(value, right.get(key)))
  );
}

/**
 * The market sends each answer twice, as text and as an object, because some clients show the model only one of them. If
 * the two differ, or a field is missing, wrong or unknown, nothing of the answer is used.
 */
export function readResult<Name extends PublicTool>(
  name: Name,
  { isError, content, structuredContent }: CallToolResult,
): Result<ToolOutput<Name>> {
  const [first] = content;
  const text = content.length === 1 && first?.type === "text" ? first.text : undefined;
  if (isError) {
    // Arguments that pass here and not there, such as an asset the market does not have. The MCP library writes this.
    if (text?.startsWith("Input validation error")) return refuse("invalid_request");
    const frame = errorFrame.safeParse(parseJson(text));
    if (!frame.success) return refuse("market_unavailable");
    const { code, retryAfterSeconds } = frame.data.error;
    return refuse(knownCodes.get(code) ?? "market_unavailable", retryAfterSeconds);
  }
  if (!isSameJson(parseJson(text), structuredContent)) return refuse("market_unavailable");
  const parsed = toolContracts[name].output.safeParse(structuredContent);
  // The compiler cannot see that the schema under `Name` describes the output of `Name`.
  return parsed.success ? ok(parsed.data as ToolOutput<Name>) : refuse("market_unavailable");
}
