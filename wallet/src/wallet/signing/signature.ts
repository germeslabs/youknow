import { hexToBigInt, recoverAddress, slice } from "viem";

type Hex = `0x${string}`;

/** Half of the order of secp256k1. USDC refuses a signature with a larger `s`. */
const MAX_S = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;

/**
 * The signature in lower case when `signer` has made it for `digest`, otherwise `undefined`. Only the form that USDC takes
 * from an address without code: 65 bytes, a low `s`, and `v` of 27 or 28.
 */
export async function readSignature(
  value: unknown,
  { digest, signer }: { digest: Hex; signer: Hex },
): Promise<Hex | undefined> {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{128}(?:1[bB]|1[cC])$/.test(value))
    return undefined;
  const signature = value.toLowerCase() as Hex;
  if (hexToBigInt(slice(signature, 32, 64)) > MAX_S) return undefined;
  try {
    const recovered = await recoverAddress({ hash: digest, signature });
    return recovered.toLowerCase() === signer.toLowerCase() ? signature : undefined;
  } catch {
    // Not a point of the curve. The text of the error holds the signature.
    return undefined;
  }
}
