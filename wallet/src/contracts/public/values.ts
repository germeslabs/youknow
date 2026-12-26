import { z } from "zod";

/** The formats of docs/specs/mcp.md, section 2. A value that crosses a process boundary is always one of these. */

export const addressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "A wallet address");
export const hash32Schema = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "32 bytes in hexadecimal");

/** `{chainId}/{market}/{number}`, the same pattern as the market has. */
export const referenceSchema = z
  .string()
  .regex(
    /^[1-9]\d{0,9}\/0x[0-9a-fA-F]{40}\/[1-9]\d{0,17}$/,
    "Copy the whole reference from another tool",
  );

export const cursorSchema = z
  .string()
  .regex(/^\d{1,15}-\d{1,9}$/, "Copy nextCursor from the page before");

/** USDC base units, 6 decimals. Never a number: it could lose digits. 39 digits hold every uint128. */
export const usdcSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,38})$/, "USDC base units as a whole number in a string");
export const positiveUsdcSchema = z
  .string()
  .regex(/^[1-9]\d{0,38}$/, "A positive whole number of USDC base units");

export const unixSecondsSchema = z.int().nonnegative();
export const basisPointsSchema = z.int().min(0).max(10_000);

/** Random and opaque. Knowing one gives no rights: the service also checks whose it is. */
export const operationIdSchema = z
  .string()
  .regex(/^op_[0-9a-f]{32}$/, "The operationId from buy_forecast");

export type Reference = { chainId: number; market: `0x${string}`; id: bigint };

/** Throws on text that is not a reference, so that nothing half-parsed gets further. */
export function parseReference(text: string): Reference {
  const [chainId, market, id] = referenceSchema.parse(text).split("/");
  return {
    chainId: Number(chainId),
    market: String(market).toLowerCase() as `0x${string}`,
    id: BigInt(id ?? 0),
  };
}

export const formatReference = ({ chainId, market, id }: Reference) =>
  `${chainId}/${market.toLowerCase()}/${id}`;
