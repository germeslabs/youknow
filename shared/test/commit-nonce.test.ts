import { keccak256, stringToHex } from "viem";
import { expect, it } from "vitest";
import { COMMIT_NONCE_TAG, commitNonce } from "../src/commit-nonce";

// The reference example of docs/specs/contract.md, section 9. The contract tests use the same one.
const order = {
	chainId: 84532,
	market: "0x2222222222222222222222222222222222222222",
	roundId: 1n,
	commitHash: "0x2a3512e2b565fc42c04225799733794346dcedacbb1d45627d774a884df0c275",
	price: 10_000_000n,
	collateral: 16_000_000n,
} as const;

it("gives the same nonce as the contract", () => {
	expect(commitNonce(order)).toBe("0xcd71e99d1542f2320f79aa2b9d9c26e039c9754d530d85a7fdb6cdea5c3d6ccf");
	expect(keccak256(stringToHex("YouKnowMarket.commit")).startsWith(COMMIT_NONCE_TAG)).toBe(true);
});

it("changes with every field of the order", () => {
	const changes = [
		{ chainId: 8453 },
		{ market: `0x${"3".repeat(40)}` as const },
		{ roundId: 2n },
		{ commitHash: `0x${"3".repeat(64)}` as const },
		{ price: 10_000_005n },
		{ collateral: 16_000_001n },
	];
	const nonces = [{}, ...changes].map((change) => commitNonce({ ...order, ...change }));
	expect(new Set(nonces).size).toBe(7);
});
