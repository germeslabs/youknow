import { expect, it } from "vitest";
import { belongsToEntry, hashForecast } from "../src/forecast";

// The reference example of docs/specs/contract.md. The contract tests use the same one.
const envelope = {
	roundId: 1n,
	seller: "0x1111111111111111111111111111111111111111",
	probs: [6200, 4500],
	salt: "0x000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
} as const;
const commitHash = "0x2a3512e2b565fc42c04225799733794346dcedacbb1d45627d774a884df0c275";
const entry = { roundId: envelope.roundId, seller: envelope.seller, commitHash } as const;

it("gives the same hash as the contract", () => {
	expect(hashForecast(envelope)).toBe(commitHash);
});

it("matches the forecast with its entry", () => {
	expect(belongsToEntry(envelope, entry)).toBe(true);
});

it.each([
	["another seller who copied the hash", { ...entry, seller: `0x${"22".repeat(20)}` as const }],
	["another round with a copied hash", { ...entry, roundId: 2n }],
	["another hash", { ...entry, commitHash: `0x${"33".repeat(32)}` as const }],
])("does not match %s", (_, other) => {
	expect(belongsToEntry(envelope, other)).toBe(false);
});

it("refuses a value of a wrong size without repeating it", () => {
	const wrong = [
		{ salt: `0x${"ab".repeat(31)}` as const },
		{ salt: `0x${"zz".repeat(32)}` as const },
		{ probs: [70_123, 4500] },
		{ probs: [61.77, 4500] },
		{ probs: [-1234, 4500] },
	];
	for (const change of wrong) {
		expect(() => hashForecast({ ...envelope, ...change })).toThrow(/^(The salt|Every probability) must/);
	}
});
