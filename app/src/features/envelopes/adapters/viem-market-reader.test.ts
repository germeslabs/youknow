import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import {
	createPublicClient,
	custom,
	decodeFunctionData,
	encodeFunctionResult,
	type Hex,
	zeroHash,
} from "viem";
import { baseSepolia } from "viem/chains";
import { expect, it, vi } from "vitest";
import { type ChainClient, createChainClient } from "#/platform/chain/client";
import { createViemMarketReader } from "./viem-market-reader";

const abi = youKnowMarketAbis[1];
const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const commitHash = `0x${"7".repeat(64)}` as const;
const deployment: Deployment = {
	chainId: 84532,
	market: address("a"),
	abi: 1,
	deployBlock: 1,
	usdc: address("b"),
	priceSource: address("c"),
};

function answer(data: Hex, knownEntry: object = {}): Hex {
	const { functionName, args } = decodeFunctionData({ abi, data });
	if (functionName === "entryIdOf") {
		const result = args[1] === address("1") ? 5n : 0n;
		return encodeFunctionResult({ abi, functionName, result });
	}
	if (functionName === "purchaseOf") {
		// Bought, bought and refunded, or nothing.
		const result =
			args[1] === address("8") ? 1 : args[1] === address("7") ? 2 : 0;
		return encodeFunctionResult({ abi, functionName, result });
	}
	if (functionName === "getEntry") {
		const result = {
			seller: address("1"),
			roundId: 1n,
			status: args[0] === 5n ? 1 : 0,
			payoutClaimed: false,
			commitHash,
			price: 5n,
			collateral: 8n,
			sold: 0n,
			score: 0n,
			...knownEntry,
		};
		return encodeFunctionResult({ abi, functionName, result });
	}
	if (functionName !== "getRound") throw new Error(functionName);
	const exists = args[0] === 1n;
	const result = {
		start: exists ? 100n : 0n,
		end: exists ? 200n : 0n,
		revealWindow: 0n,
		voidDelay: 0n,
		settledAt: 0n,
		status: exists ? 1 : 0,
		outcomes: 0,
		benchmark: zeroHash,
		assets: exists ? [zeroHash, commitHash] : [],
	};
	return encodeFunctionResult({ abi, functionName, result });
}

const createClient = (knownEntry?: object) =>
	createPublicClient({
		chain: baseSepolia,
		transport: custom({
			request: async ({ method, params }) =>
				method === "eth_call"
					? answer(params[0].data, knownEntry)
					: { timestamp: "0x32", number: "0x1", transactions: [] },
		}),
	}) as unknown as ChainClient;

it("reads the round, the time of the latest block and the committed hash", async () => {
	const reader = createViemMarketReader(createClient());
	expect(await reader.loadRound(deployment, 1n)).toEqual({
		start: 100n,
		now: 50n,
		assets: [zeroHash, commitHash],
	});
	expect(await reader.loadRound(deployment, 2n)).toBeUndefined();
	expect(await reader.loadCommitHash(deployment, 1n, address("1"))).toBe(
		commitHash,
	);
	expect(
		await reader.loadCommitHash(deployment, 1n, address("2")),
	).toBeUndefined();
});

it("reads whether somebody has bought an entry", async () => {
	const reader = createViemMarketReader(createClient());
	const facts = {
		roundId: 1n,
		seller: address("1"),
		commitHash,
		assets: [zeroHash, commitHash],
		start: 100n,
		now: 50n,
	};
	expect(await reader.loadPurchase(deployment, 5n, address("8"))).toEqual({
		...facts,
		hasBought: true,
	});
	expect(await reader.loadPurchase(deployment, 5n, address("7"))).toMatchObject(
		{ hasBought: true },
	);
	expect(await reader.loadPurchase(deployment, 5n, address("9"))).toEqual({
		...facts,
		hasBought: false,
	});
	expect(
		await reader.loadPurchase(deployment, 6n, address("8")),
	).toBeUndefined();
	await expect(
		createViemMarketReader(createClient({ roundId: 2n })).loadPurchase(
			deployment,
			5n,
			address("8"),
		),
	).rejects.toMatchObject({ code: "chain.behind" });
});

it.each([
	["does not know it yet", { status: 0, seller: address("0"), roundId: 0n }],
	["has another seller under its id", { seller: address("2") }],
	["has another round under its id", { roundId: 2n }],
])("asks to repeat when the second server %s", async (_, knownEntry) => {
	const reader = createViemMarketReader(createClient(knownEntry));
	await expect(
		reader.loadCommitHash(deployment, 1n, address("1")),
	).rejects.toMatchObject({ kind: "unavailable", code: "chain.behind" });
});

it("reports a silent node as unavailable, not as a missing round, and does not log its address", async () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const reader = createViemMarketReader(
		createChainClient("http://127.0.0.1:1/secret-path"),
	);
	await expect(reader.loadRound(deployment, 1n)).rejects.toMatchObject({
		kind: "unavailable",
		code: "chain.unavailable",
	});
	expect(JSON.stringify(log.mock.calls)).not.toContain("secret-path");
});

it("lets a smart wallet decide about its signature, and does not take a failed node for a refusal", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const ask = (call: () => Promise<Hex>) =>
		createViemMarketReader(
			createPublicClient({
				chain: baseSepolia,
				transport: custom(
					{
						request: async ({ method }) =>
							method === "eth_getCode" ? "0x60" : call(),
					},
					{ retryCount: 0 },
				),
			}) as unknown as ChainClient,
		).isSignedByBuyer({
			chainId: 84532,
			market: deployment.market,
			entryId: 5n,
			buyer: address("8"),
			expiresAt: 100,
			signature: "0x12",
		});
	const fail = (code: number, message: string) => async () => {
		throw Object.assign(new Error(message), { code });
	};
	expect(await ask(async () => `0x1626ba7e${"0".repeat(56)}`)).toBe(true);
	expect(await ask(async () => `0xffffffff${"0".repeat(56)}`)).toBe(false);
	expect(await ask(async () => "0x")).toBe(false);
	expect(await ask(fail(3, "execution reverted"))).toBe(false);
	for (const failure of [
		fail(429, "too many requests"),
		fail(-32603, "internal error"),
	])
		await expect(ask(failure)).rejects.toMatchObject({
			kind: "unavailable",
			code: "chain.unavailable",
		});
});
