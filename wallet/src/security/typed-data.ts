import { hashTypedData } from "viem";
import { z } from "zod";
import { addressSchema, hash32Schema } from "#/contracts/public";
import type { CheckedOrder } from "#/contracts/service";
import { type Hex, toLower } from "./hex";

/** What USDC on Base Sepolia answers to `name()` and `version()`. A wallet signs them. */
const usdcDomain = { name: "USDC", version: "2" } as const;

/** The names, the types and their order are a part of what is signed. The same as in the market. */
const signedTypes = {
  EIP712Domain: [
    { name: "name", type: "string" },
    { name: "version", type: "string" },
    { name: "chainId", type: "uint256" },
    { name: "verifyingContract", type: "address" },
  ],
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

/** One spelling for one number: no sign, spaces, exponent or leading zeros. 78 digits hold every uint256. */
const uintSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,77})$/)
  .transform(BigInt);
const hexSchema = (format: z.ZodString) => format.transform(toLower);

const fieldListSchema = (fields: readonly { name: string; type: string }[]) =>
  z
    .array(z.strictObject({ name: z.string(), type: z.string() }))
    .refine(
      (list) =>
        list.length === fields.length &&
        fields.every(
          ({ name, type }, index) => list[index]?.name === name && list[index]?.type === type,
        ),
    );

/** Strict everywhere: an extra key could mean something to a wallet that nobody has checked here. */
const typedDataSchema = z.strictObject({
  domain: z.strictObject({
    name: z.literal(usdcDomain.name),
    version: z.literal(usdcDomain.version),
    chainId: z.int().positive(),
    verifyingContract: hexSchema(addressSchema),
  }),
  types: z.strictObject({
    EIP712Domain: fieldListSchema(signedTypes.EIP712Domain),
    TransferWithAuthorization: fieldListSchema(signedTypes.TransferWithAuthorization),
  }),
  primaryType: z.literal("TransferWithAuthorization"),
  message: z.strictObject({
    from: hexSchema(addressSchema),
    to: hexSchema(addressSchema),
    value: uintSchema,
    validAfter: uintSchema,
    validBefore: uintSchema,
    nonce: hexSchema(hash32Schema),
  }),
});

export type UncheckedTransfer = z.infer<typeof typedDataSchema>;

/** The parsed data, or the path of a part that has a wrong form. Never repeats a value of the market. */
export function parseTypedData(
  value: unknown,
): { ok: true; value: UncheckedTransfer } | { ok: false; field: string } {
  const parsed = typedDataSchema.safeParse(value);
  if (parsed.success) return { ok: true, value: parsed.data };
  // Path parts are our own names here: an unknown key is reported at the object that holds it.
  return { ok: false, field: ["typedData", ...(parsed.error.issues[0]?.path ?? [])].join(".") };
}

/**
 * What the wallet signs. Built only from the checked order, so no byte of the market's answer reaches the signer
 * unread. Numbers are strings, as Coinbase CDP takes them.
 */
export function toTypedData({ entry, usdc, authorization }: CheckedOrder) {
  const { from, to, value, validAfter, validBefore, nonce } = authorization;
  return {
    domain: { ...usdcDomain, chainId: entry.chainId, verifyingContract: usdc },
    types: signedTypes,
    primaryType: "TransferWithAuthorization",
    message: {
      from,
      to,
      value: String(value),
      validAfter: String(validAfter),
      validBefore: String(validBefore),
      nonce,
    },
  } as const;
}

/** The 32 bytes under the signature, to verify a signature or to compare with another implementation. */
export const hashOrder = ({ entry, usdc, authorization }: CheckedOrder): Hex =>
  hashTypedData({
    domain: { ...usdcDomain, chainId: entry.chainId, verifyingContract: usdc },
    // viem adds the type of the domain itself.
    types: { TransferWithAuthorization: signedTypes.TransferWithAuthorization },
    primaryType: "TransferWithAuthorization",
    message: authorization,
  });
