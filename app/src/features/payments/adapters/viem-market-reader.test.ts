import type { Deployment } from "@youknow/shared";
import {
	ContractFunctionZeroDataError,
	concat,
	HttpRequestError,
	hexToBigInt,
	numberToHex,
	parseSignature,
	serializeCompactSignature,
	signatureToCompactSignature,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { expect, it, vi } from "vitest";
import type { ChainClient } from "#/platform/chain/client";
import type { Authorization } from "../domain/order";
import { createViemMarketReader, transferTypes } from "./viem-market-reader";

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

/** `code` is what the node has at the signer's address, `answer` is what that code says about a signature. */
function setup(code?: `0x${string}`, answer: () => Promise<string> = yes) {
	const client = { getCode: async () => code, readContract: answer };
	return createViemMarketReader(client as unknown as ChainClient);
}
const yes = async () => "0x1626ba7e";

async function sign(): Promise<Authorization> {
	const signature = await signer.signTypedData({
		// Written out: name and version must be those of the real USDC.
		domain: {
			name: "USDC",
			version: "2",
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

it("refuses forms of a signature that USDC refuses", async () => {
	const signed = await sign();
	const { r, s, yParity } = parseSignature(signed.signature);
	const order =
		0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
	const highS = numberToHex(order - hexToBigInt(s), { size: 32 });
	for (const signature of [
		serializeCompactSignature(signatureToCompactSignature({ r, s, yParity })),
		concat([r, s, numberToHex(yParity, { size: 1 })]),
		concat([r, highS, yParity === 0 ? "0x1c" : "0x1b"]),
	])
		expect(await setup().isSignedBy(deployment, { ...signed, signature })).toBe(
			false,
		);
});

it("lets the code of a wallet decide about its signature", async () => {
	const signed = { ...message, signature: "0x12" } as const;
	expect(await setup("0x60").isSignedBy(deployment, signed)).toBe(true);
});

it("refuses the signature of the key when the wallet has code that does not accept it", async () => {
	const signed = await sign();
	const no = async () => "0xffffffff";
	const noAnswer = async () => {
		throw new ContractFunctionZeroDataError({
			functionName: "isValidSignature",
		});
	};
	expect(await setup("0xef0100", no).isSignedBy(deployment, signed)).toBe(
		false,
	);
	expect(await setup("0xef0100", noAnswer).isSignedBy(deployment, signed)).toBe(
		false,
	);
});

it("does not take a silent node for a refusal", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const silent = async () => {
		throw new HttpRequestError({ url: "http://localhost" });
	};
	await expect(
		setup("0xef0100", silent).isSignedBy(deployment, await sign()),
	).rejects.toMatchObject({ code: "chain.unavailable" });
});

it("asks to repeat when one server of the node knows the entry of a seller and another does not", async () => {
	const load = (entry: object) => {
		const readContract = async ({ functionName }: { functionName: string }) =>
			functionName === "entryIdOf" ? 5n : entry;
		return createViemMarketReader({
			readContract,
		} as unknown as ChainClient).loadEntryOf(deployment, 1n, address("1"));
	};
	const entry = {
		status: 1,
		roundId: 1n,
		seller: address("1"),
		commitHash: `0x${"7".repeat(64)}`,
		price: 1_000_000n,
		collateral: 4_800_000n,
	};
	expect(await load(entry)).toEqual({
		entryId: 5n,
		commitHash: entry.commitHash,
		price: entry.price,
		collateral: entry.collateral,
	});
	for (const change of [
		{ status: 0 },
		{ roundId: 2n },
		{ seller: address("2") },
	])
		await expect(load({ ...entry, ...change })).rejects.toMatchObject({
			code: "chain.behind",
		});
});

it("asks USDC about the balance and the nonce of the signer", async () => {
	const signed = { ...message, signature: "0x12" } as const;
	const readContract = vi.fn(async ({ functionName }) =>
		functionName === "balanceOf" ? 7n : true,
	);
	const reader = createViemMarketReader({
		readContract,
	} as unknown as ChainClient);
	expect(await reader.loadWallet(deployment, signed)).toEqual({
		balance: 7n,
		isNonceUsed: true,
	});
	expect(
		readContract.mock.calls.map(([call]) => [
			call.address,
			call.functionName,
			call.args,
		]),
	).toEqual([
		[deployment.usdc, "balanceOf", [message.from]],
		[deployment.usdc, "authorizationState", [message.from, message.nonce]],
	]);
});
