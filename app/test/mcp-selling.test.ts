import { hashForecast } from "@youknow/shared";
import { concat, encodeAbiParameters, keccak256, slice } from "viem";
import { beforeEach, expect, it, vi } from "vitest";
import {
	agent,
	entry,
	round,
	START,
	sold,
	startMarket,
	stranger,
} from "./support/mcp-market";

const seller = agent.address;
const forecast = { round, seller, probabilities: { SOL: 4900, ETH: 6200 } };
let log: string[] = [];

beforeEach(() => {
	log = [];
	const keep = (...line: unknown[]) => void log.push(line.join(" "));
	vi.spyOn(console, "info").mockImplementation(keep);
	vi.spyOn(console, "error").mockImplementation(keep);
});

it("sells a forecast: one collateral, however often the agent repeats", async () => {
	const { call, payments, envelopes, finish } = await startMarket();

	const order = await call("prepare_commit", forecast);
	expect(order).toMatchObject({
		state: "sign",
		entry: null,
		price: "1000000",
		copies: 3,
		collateral: "4800000",
		largestLossAfterMiss: "4512000",
		lossIfNotRevealed: "4800000",
		startsAt: Number(START),
		now: 5000,
		envelope: { round, probs: [6200, 4900] },
	});
	expect(order.typedData.message.value).toBe("4800000");
	expect(order.warning).toContain("SOL");
	expect(order.warning).not.toContain("ETH");
	expect(order.summary).toContain("session key");
	const { salt, commitHash, probs } = order.envelope;
	expect(
		hashForecast({ roundId: 1n, seller: order.envelope.seller, probs, salt }),
	).toBe(commitHash);
	expect(envelopes()).toHaveLength(1);

	const signature = await agent.signTypedData(order.typedData);
	const second = { orderId: order.orderId, signature };
	expect(await call("prepare_commit", second)).toMatchObject({
		state: "queued",
		entry: null,
	});
	await call("prepare_commit", second);
	expect(payments()).toHaveLength(1);

	finish("done", "7");
	expect(await call("prepare_commit", second)).toMatchObject({
		state: "done",
		entry: round.replace(/1$/, "7"),
	});

	expect(log.length).toBeGreaterThan(0);
	expect(log.join("\n")).not.toContain(salt.slice(2));
	expect(log.join("\n")).not.toContain("6200");
	expect(log.join("\n")).not.toContain(signature.slice(2, 40));
});

it("gives everything to check the nonce by the text of the answer alone", async () => {
	const { call } = await startMarket();
	const { envelope, price, collateral, typedData, check } = await call(
		"prepare_commit",
		forecast,
	);
	const [chainId, market, roundId] = envelope.round.split("/");
	// Not with the function of the server: this is what an agent does with the text.
	const tag = check.join(" ").match(/nonce = (0x[0-9a-f]{16}) /)?.[1];
	const order = keccak256(
		encodeAbiParameters(
			["uint256", "address", "uint256", "bytes32", "uint256", "uint256"].map(
				(type) => ({ type }),
			),
			[
				BigInt(chainId),
				market,
				BigInt(roundId),
				envelope.commitHash,
				BigInt(price),
				BigInt(collateral),
			],
		),
	);

	expect(typedData.message).toMatchObject({
		nonce: concat([tag, slice(order, 0, 24)]),
		to: market,
		value: collateral,
	});
});

it("does not tell whether the same forecast was prepared before", async () => {
	const { call } = await startMarket();
	const first = await call("prepare_commit", forecast);
	const again = await call("prepare_commit", forecast);

	expect(again.state).toBe("sign");
	expect(again.envelope.salt).not.toBe(first.envelope.salt);
	expect(again.envelope.commitHash).not.toBe(first.envelope.commitHash);
});

it("takes the price and the copies of the seller", async () => {
	const { call } = await startMarket();
	expect(
		await call("prepare_commit", { ...forecast, price: "500000", copies: 10 }),
	).toMatchObject({ price: "500000", copies: 10, collateral: "8000000" });
});

it.each([
	["62 instead of 6200", { probabilities: { ETH: 62, SOL: 4500 } }, "62% is"],
	["a share of one", { probabilities: { ETH: 0.62, SOL: 4500 } }, "62% is"],
	["a missing asset", { probabilities: { ETH: 6200 } }, "ETH, SOL"],
	["1 instead of 1 USDC", { price: "1" }, "1 USDC is 1000000"],
	["a price in dollars", { price: "1.5" }, "1 USDC is 1000000"],
	["a price that is no number", { price: "abc" }, "1 USDC is 1000000"],
	["no copies", { copies: 0 }, "copies"],
	["half a step", { seller: undefined }, "optional: price, copies"],
	["both steps", { orderId: "order_1" }, "orderId"],
])("refuses %s and keeps nothing", async (_, change, text) => {
	const { call, envelopes } = await startMarket();
	const { error } = await call("prepare_commit", { ...forecast, ...change });

	expect(error.message).toContain(text);
	expect(envelopes()).toEqual([]);
});

it("refuses a second forecast before keeping it", async () => {
	const { call, chain, envelopes } = await startMarket();
	chain.entryOf.set(seller.toLowerCase(), 5n);

	expect(await call("prepare_commit", forecast)).toMatchObject({
		error: { code: "envelopes.already_committed" },
	});
	expect(envelopes()).toEqual([]);
});

it("refuses the signature of another wallet and charges nothing", async () => {
	const { call, payments } = await startMarket();
	const { orderId, typedData } = await call("prepare_commit", forecast);

	expect(
		await call("prepare_commit", {
			orderId,
			signature: await stranger.signTypedData(typedData),
		}),
	).toMatchObject({ error: { code: "payments.bad_signature" } });
	expect(payments()).toEqual([]);
});

it("does not finish an order that buys a forecast", async () => {
	const { call, application, payments } = await startMarket();
	await application.submitEnvelope(sold);
	const { orderId, typedData } = await call("prepare_buy", {
		entry,
		buyer: seller,
	});

	const { error } = await call("prepare_commit", {
		orderId,
		signature: await agent.signTypedData(typedData),
	});
	expect(error.code).toBe("request.wrong_order");
	expect(error.message).toContain("prepare_buy");
	expect(payments()).toEqual([]);
});

it("keeps nothing while payments are paused", async () => {
	const { call, envelopes, pausePayments } = await startMarket();
	pausePayments();

	expect(await call("prepare_commit", forecast)).toMatchObject({
		error: { code: "payments.paused" },
	});
	expect(envelopes()).toEqual([]);
});

it("says that the wallet has too little before it keeps the forecast", async () => {
	const { call, chain, envelopes } = await startMarket();
	chain.balance = 4_799_999n;

	expect(await call("prepare_commit", forecast)).toMatchObject({
		error: { code: "payments.too_little_usdc" },
	});
	expect(envelopes()).toEqual([]);
});

it("refuses a round that has started", async () => {
	const { call, chain, envelopes } = await startMarket();
	chain.now = START;

	expect(await call("prepare_commit", forecast)).toMatchObject({
		error: { code: "payments.too_late" },
	});
	expect(envelopes()).toEqual([]);
});
