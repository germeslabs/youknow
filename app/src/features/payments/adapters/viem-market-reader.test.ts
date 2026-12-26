import type { Deployment } from "@youknow/shared";
import { privateKeyToAccount } from "viem/accounts";
import { expect, it } from "vitest";
import type { ChainClient } from "#/platform/chain/client";
import type { Authorization } from "../domain/order";
import {
	createViemMarketReader,
	transferTypes,
	usdcDomain,
} from "./viem-market-reader";

const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const deployment: Deployment = {
	chainId: 84532,
	market: address("a"),
	abi: 1,
	deployBlock: 1,
	usdc: address("b"),
	priceSource: address("c"),
};
// The private key 1, which everybody knows.
const signer = privateKeyToAccount(`0x${"1".padStart(64, "0")}`);
const message = {
	from: signer.address.toLowerCase() as `0x${string}`,
	to: deployment.market,
	value: 5n,
	validAfter: 0n,
	validBefore: 900n,
	nonce: `0x${"1".repeat(64)}`,
} as const;

/** `code` is what the node has at the signer's address. */
function setup(code?: `0x${string}`) {
	const client = {
		getCode: async () => code,
		verifyTypedData: async () => true,
	};
	return createViemMarketReader(client as unknown as ChainClient);
}

async function sign(): Promise<Authorization> {
	const signature = await signer.signTypedData({
		domain: {
			...usdcDomain,
			chainId: deployment.chainId,
			verifyingContract: deployment.usdc,
		},
		types: transferTypes,
		primaryType: "TransferWithAuthorization",
		message,
	});
	return { ...message, signature };
}

it("accepts the signature of an ordinary wallet and refuses any change", async () => {
	const reader = setup();
	const signed = await sign();
	expect(await reader.isSignedBy(deployment, signed)).toBe(true);
	for (const change of [
		{ value: 6n },
		{ to: address("9") },
		{ from: address("9") },
		{ validBefore: 901n },
		{ signature: "0x12" as const },
	])
		expect(await reader.isSignedBy(deployment, { ...signed, ...change })).toBe(
			false,
		);
});

it("lets a smart wallet decide about its signature", async () => {
	const signed = { ...message, signature: "0x12" } as const;
	expect(await setup("0x60").isSignedBy(deployment, signed)).toBe(true);
});
