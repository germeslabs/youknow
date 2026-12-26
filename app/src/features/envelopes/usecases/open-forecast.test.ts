import {
	type Deployment,
	hashForecast,
	openForecastMessage,
} from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { privateKeyToAccount } from "viem/accounts";
import { expect, it } from "vitest";
import type { ChainClient } from "#/platform/chain/client";
import { createNodeCheck } from "#/platform/chain/node-check";
import { createSqliteEnvelopeStore } from "../adapters/sqlite-envelope-store";
import { createViemMarketReader } from "../adapters/viem-market-reader";
import { postOpen } from "../api/post-open";
import type { OpenRequest, PurchaseFacts } from "../domain/envelope";
import { openForecast } from "./open-forecast";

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
const buyer = signer.address.toLowerCase() as `0x${string}`;
const forecast = {
	chainId: 84532,
	market: deployment.market,
	roundId: 1n,
	seller: address("1"),
	probs: [6200, 4500],
	salt: `0x${"2".repeat(64)}` as const,
};
const START = 1000n;

async function setup(change: Partial<PurchaseFacts> = {}) {
	const db = openDatabase();
	const store = createSqliteEnvelopeStore(db);
	await store.save(
		{ ...forecast, commitHash: hashForecast(forecast) },
		{ createdAt: new Date(0), limit: 10 },
	);
	const log: string[] = [];
	// The signature is checked for real. An ordinary wallet needs no node for it.
	const { isSignedByBuyer } = createViemMarketReader({
		getCode: async () => undefined,
	} as unknown as ChainClient);
	const deps = {
		findMarket: (_: number, market: string) =>
			market === deployment.market ? deployment : undefined,
		reader: {
			isSignedByBuyer,
			loadPurchase: async (_: Deployment, entryId: bigint) =>
				entryId === 5n
					? {
							roundId: 1n,
							seller: forecast.seller,
							commitHash: hashForecast(forecast),
							hasBought: true,
							assets: [],
							start: START,
							now: START,
							...change,
						}
					: undefined,
		},
		checkNodeKnows: createNodeCheck(db),
		store,
		logError: (message: string) => log.push(message),
	};
	return {
		log,
		/** What the worker has read from the contract. */
		seen: (name: string, entryId: string, account: string | null = null) =>
			db
				.prepare(
					"INSERT INTO events VALUES (84532, ?, 1, 0, ?, 0, ?, '1', ?, ?, '{}')",
				)
				.run(deployment.market, name, name, entryId, account),
		open: (request: OpenRequest) => openForecast(deps, request),
	};
}

async function sign(
	change: Partial<OpenRequest> = {},
	sentInstead: Partial<OpenRequest> = {},
): Promise<OpenRequest> {
	const request = {
		chainId: 84532,
		market: deployment.market,
		entryId: 5n,
		buyer,
		expiresAt: Number(START) + 300,
		...change,
	};
	const signature = await signer.signMessage({
		message: openForecastMessage(request),
	});
	return { ...request, signature, ...sentInstead };
}

it("gives the buyer the forecast from the first second of the round", async () => {
	const { open } = await setup();
	expect(await open(await sign())).toEqual(forecast);
});

it("takes a signature until its last second", async () => {
	const { open } = await setup();
	expect(await open(await sign({ expiresAt: Number(START) }))).toEqual(
		forecast,
	);
});

it("asks to repeat when the node is behind and does not know the entry or the purchase", async () => {
	const { open, seen } = await setup({ hasBought: false });
	await expect(open(await sign())).rejects.toMatchObject({ kind: "forbidden" });
	seen("ForecastCommitted", "6");
	seen("ForecastBought", "5", buyer);
	for (const entryId of [5n, 6n])
		await expect(open(await sign({ entryId }))).rejects.toMatchObject({
			kind: "unavailable",
			code: "chain.behind",
		});
});

it("gives nothing one second earlier", async () => {
	const { open } = await setup({ now: START - 1n });
	const request = await sign({ expiresAt: Number(START) + 100 });
	await expect(open(request)).rejects.toMatchObject({
		code: "envelopes.round_not_started",
	});
});

it.each<[string, Partial<OpenRequest>, Partial<OpenRequest>, string]>([
	["an old signature", { expiresAt: 999 }, {}, "envelopes.expired"],
	[
		"one that is valid too long",
		{ expiresAt: 1301 },
		{},
		"envelopes.valid_too_long",
	],
	[
		"a later time than the signed one",
		{ expiresAt: 999 },
		{ expiresAt: 1200 },
		"envelopes.bad_signature",
	],
	[
		"the name of another buyer",
		{},
		{ buyer: address("9") },
		"envelopes.bad_signature",
	],
	["a broken signature", {}, { signature: "0x12" }, "envelopes.bad_signature"],
	[
		"a signature for another entry",
		{ entryId: 6n },
		{ entryId: 5n },
		"envelopes.bad_signature",
	],
	["an unknown entry", { entryId: 6n }, {}, "envelopes.unknown_entry"],
	[
		"an unknown market",
		{ market: address("d") },
		{},
		"envelopes.unknown_market",
	],
])("refuses %s", async (_, change, sentInstead, code) => {
	const { open } = await setup();
	await expect(open(await sign(change, sentInstead))).rejects.toMatchObject({
		code,
	});
});

it("tells somebody who has not bought nothing about the round", async () => {
	const { open } = await setup({ hasBought: false, now: START - 1n });
	const request = await sign({ expiresAt: Number(START) + 100 });
	await expect(open(request)).rejects.toMatchObject({
		kind: "forbidden",
		code: "envelopes.not_bought",
	});
});

it("does not open a forecast for an entry of a seller who copied its hash", async () => {
	const { open, log } = await setup({ seller: address("3") });
	await expect(open(await sign())).rejects.toMatchObject({
		code: "envelopes.not_stored",
	});
	expect(log).toEqual([expect.stringContaining("entry 5")]);
});

it("answers over HTTP with the forecast, and never lets it be cached", async () => {
	const { open } = await setup();
	const { expiresAt, signature } = await sign();
	const post = (body: unknown) =>
		postOpen(
			{ checkRate: () => {}, openForecast: open },
			new Request("http://localhost", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(body),
			}),
			Promise.resolve({
				chainId: "84532",
				market: deployment.market,
				entryId: "5",
			}),
		);
	const response = await post({ buyer, expiresAt, signature });
	expect(response.status).toBe(200);
	expect(response.headers.get("Cache-Control")).toBe("no-store");
	expect(await response.json()).toEqual({ ...forecast, roundId: "1" });

	const refused = await post({ buyer, expiresAt, signature: "0x12" });
	expect(refused.status).toBe(401);
	expect(await refused.text()).not.toMatch(/6200|0x12/);
});
