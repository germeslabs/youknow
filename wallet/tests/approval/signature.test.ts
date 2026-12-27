import { hashMessage } from "viem";
import { expect, it } from "vitest";
import { readSignature } from "#/wallet/signing/signature";
import { owner } from "./setup";

const digest = hashMessage("a synthetic text");
const signature = await owner.signMessage({ message: "a synthetic text" });
const expected = { digest, signer: owner.address };

const r = signature.slice(2, 66);
const s = BigInt(`0x${signature.slice(66, 130)}`);
const v = signature.slice(130);
const ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

it("accepts the signature of the buyer in one spelling", async () => {
  expect(await readSignature(signature, expected)).toBe(signature);
  const capitals = `0x${signature.slice(2).toUpperCase()}`;
  expect(await readSignature(capitals, expected)).toBe(signature);
});

it.each<[string, unknown]>([
  // The same signature mathematically, which `ecrecover` accepts and USDC refuses.
  ["a high s", `0x${r}${(ORDER - s).toString(16).padStart(64, "0")}${v === "1b" ? "1c" : "1b"}`],
  ["the other v", `0x${signature.slice(2, 130)}${v === "1b" ? "1c" : "1b"}`],
  ["v of 0 or 1", `0x${signature.slice(2, 130)}${v === "1b" ? "00" : "01"}`],
  ["the short form of 64 bytes", signature.slice(0, 130)],
  ["66 bytes", `${signature}00`],
  ["no prefix", signature.slice(2)],
  ["an r that is not on the curve", `0x${"ff".repeat(32)}${signature.slice(66)}`],
  ["zeros", `0x${"00".repeat(64)}1b`],
  ["an object", { signature }],
  ["nothing", undefined],
])("refuses %s", async (_, value) => {
  expect(await readSignature(value, expected)).toBeUndefined();
});

it("refuses a signature for another text", async () => {
  const other = { ...expected, digest: hashMessage("another text") };
  expect(await readSignature(signature, other)).toBeUndefined();
});
