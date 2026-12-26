import { hashForecast } from "@youknow/shared";
import { beforeEach, expect, it, vi } from "vitest";
import { REQUESTS_PER_MINUTE } from "#/platform/http/rate-limit";
import {
	agent,
	deployment,
	entry,
	START,
	sold,
	startMarket,
	stranger,
} from "./support/mcp-market";

const buyer = agent.address;
let log: string[] = [];

beforeEach(() => {
	log = [];
	const keep = (...line: unknown[]) => void log.push(line.join(" "));
	vi.spyOn(console, "info").mockImplementation(keep);
	vi.spyOn(console, "error").mockImplementation(keep);
});

async function startWithForecast() {
	const market = await startMarket();
	await market.application.submitEnvelope(sold);
	return market;
}

it("tells the buyer how to refuse a payment that is not a purchase", async () => {
	const { call } = await startWithForecast();
	const order = await call("prepare_buy", { entry, buyer });
	const { nonce, to, from, value } = order.typedData.message;
	// Only what an agent reads: the tag comes from the text of the answer.
	const tag = order.check.join(" ").match(/start with (0x[0-9a-f]{16}):/)?.[1];

	expect(tag).toBe("0xcd71e99d1542f232");
	expect(nonce.startsWith(tag)).toBe(false);
	expect(to.toLowerCase()).toBe(entry.split("/")[1]?.toLowerCase());
	expect(from.toLowerCase()).toBe(buyer.toLowerCase());
	expect(value).toBe(order.price);
	const rules = await call("get_rules", {});
	expect(rules.trust.join(" ")).toContain(tag);
});

it("buys a forecast, waits for the start and opens it", async () => {
	const { call, chain, payments, finish } = await startWithForecast();

	const order = await call("prepare_buy", { entry, buyer });
	expect(order).toMatchObject({
		state: "sign",
		price: "1000000",
		largestRefundAfterMiss: "2504000",
		refundIfNotRevealed: "2600000",
		opensAt: Number(START),
		expiresAt: 5300,
	});
	expect(order.summary).toContain("session key");
	const signature = await agent.signTypedData(order.typedData);
	const second = { orderId: order.orderId, signature };
	expect(await call("prepare_buy", second)).toMatchObject({
		state: "queued",
		entry,
	});
	expect(await call("prepare_buy", second)).toMatchObject({ state: "queued" });
	expect(payments()).toHaveLength(1);

	finish("done", "5");
	chain.buyers.add(buyer.toLowerCase());
	expect(await call("prepare_buy", second)).toMatchObject({
		state: "done",
		entry,
		opensAt: Number(START),
		txHash: `0x${"7".repeat(64)}`,
	});

	expect(await call("get_forecast", { entry, buyer })).toMatchObject({
		state: "wait",
		retryAfterSeconds: 5000,
	});
	chain.now = START;
	const { message, expiresAt } = await call("get_forecast", { entry, buyer });
	const opened = await call("get_forecast", {
		entry,
		buyer,
		expiresAt,
		signature: await agent.signMessage({ message }),
	});
	expect(opened).toMatchObject({
		state: "open",
		forecast: [
			{ asset: "ETH", probability: 6200, isUnsure: false },
			{ asset: "SOL", probability: 4900, isUnsure: true },
			{ asset: "BTC", probability: 3800, isUnsure: false },
		],
	});
	const { roundId, seller, probs, salt, commitHash } = opened.proof;
	expect(hashForecast({ roundId: BigInt(roundId), seller, probs, salt })).toBe(
		commitHash,
	);

	// Neither the forecast nor a signature may be in the log.
	expect(log.length).toBeGreaterThan(0);
	expect(log.join("\n")).not.toContain(sold.salt.slice(2));
	expect(log.join("\n")).not.toContain("6200");
	expect(log.join("\n")).not.toContain(signature.slice(2, 40));
});

it("does not ask for money when the wallet already has a copy", async () => {
	const { call, chain, payments } = await startWithForecast();
	chain.buyers.add(buyer.toLowerCase());

	const answer = await call("prepare_buy", { entry, buyer });
	expect(answer.state).toBe("done");
	expect(answer.typedData).toBeUndefined();
	expect(payments()).toEqual([]);
});

it("asks the agent to look again when the entry changed before the payment", async () => {
	const { call, chain, payments } = await startWithForecast();
	const { orderId, typedData } = await call("prepare_buy", { entry, buyer });
	chain.price = 2_000_000n;

	const { error } = await call("prepare_buy", {
		orderId,
		signature: await agent.signTypedData(typedData),
	});
	expect(error.code).toBe("payments.order_changed");
	expect(payments()).toEqual([]);
});

it("does not finish an order that sells a forecast", async () => {
	const { call, application, payments } = await startWithForecast();
	const place = {
		chainId: deployment.chainId,
		market: deployment.market,
		roundId: 1n,
	};
	const seller = buyer.toLowerCase() as `0x${string}`;
	const { commitHash } = await application.submitEnvelope({
		...place,
		seller,
		probs: [6200, 4900, 3800],
	});
	const { orderId, typedData } = await application.prepareOrder(
		{
			kind: "commit",
			...place,
			commitHash,
			price: 1_000_000n,
			collateral: 1_600_000n,
		},
		seller,
	);

	const { error } = await call("prepare_buy", {
		orderId,
		signature: await agent.signTypedData(typedData as never),
	});
	expect(error.code).toBe("request.wrong_order");
	expect(error.message).toContain("prepare_commit");
	expect(payments()).toEqual([]);
});

it("shows a finished payment while the node is silent or the entry has changed", async () => {
	const { call, chain, finish } = await startWithForecast();
	const { orderId, typedData } = await call("prepare_buy", { entry, buyer });
	const second = { orderId, signature: await agent.signTypedData(typedData) };
	await call("prepare_buy", second);
	finish("done", "5");

	chain.isSilent = true;
	// Without the node the signature cannot be checked, so nothing is told, not even "failed".
	expect(await call("prepare_buy", second)).toMatchObject({
		error: { code: "chain.unavailable", retryAfterSeconds: 5 },
	});
	chain.isSilent = false;
	chain.isMarketSilent = true;
	expect(await call("prepare_buy", second)).toMatchObject({
		state: "done",
		entry,
	});
	chain.isMarketSilent = false;
	expect(await call("prepare_buy", second)).toMatchObject({
		state: "done",
		opensAt: Number(START),
	});
	chain.commitHash = `0x${"9".repeat(64)}`;
	expect((await call("prepare_buy", second)).opensAt).toBeUndefined();
	chain.isEntryGone = true;
	const answer = await call("prepare_buy", second);
	expect(answer.state).toBe("done");
	expect(answer.opensAt).toBeUndefined();
});

it("says why a payment failed", async () => {
	const { call, finish } = await startWithForecast();
	const { orderId, typedData } = await call("prepare_buy", { entry, buyer });
	const second = {
		orderId,
		signature: await agent.signTypedData(typedData),
	};
	await call("prepare_buy", second);
	finish("failed", "5", "SoldOut");

	const answer = await call("prepare_buy", second);
	expect(answer).toMatchObject({ state: "failed", reason: "SoldOut" });
	expect(answer.summary).toContain("SoldOut");
	// Paying again at once could cost the price twice.
	expect(answer.summary).toContain(
		"Do not start a new order yet: until 1970-01-01 01:28:20 UTC",
	);
});

it("refuses the signature of another wallet and charges nothing", async () => {
	const { call, payments } = await startWithForecast();
	const { orderId, typedData } = await call("prepare_buy", { entry, buyer });

	expect(
		await call("prepare_buy", {
			orderId,
			signature: await stranger.signTypedData(typedData),
		}),
	).toMatchObject({ error: { code: "payments.bad_signature" } });
	expect(payments()).toEqual([]);
});

it("does not open a forecast for somebody who did not buy it", async () => {
	const { call, chain } = await startWithForecast();
	chain.now = START;
	chain.buyers.add(buyer.toLowerCase());

	expect(
		await call("get_forecast", { entry, buyer: stranger.address }),
	).toMatchObject({ error: { code: "envelopes.not_bought" } });

	const { message, expiresAt } = await call("get_forecast", { entry, buyer });
	const stolen = await call("get_forecast", {
		entry,
		buyer,
		expiresAt,
		signature: await stranger.signMessage({ message }),
	});
	expect(stolen).toMatchObject({ error: { code: "envelopes.bad_signature" } });
	expect(JSON.stringify(stolen)).not.toContain("6200");
});

it.each([
	["prepare_buy", {}, "nothing"],
	["prepare_buy", { entry }, "entry"],
	["prepare_buy", { entry, buyer, orderId: "order_1" }, "orderId"],
	["get_forecast", { entry, buyer, expiresAt: 1 }, "expiresAt"],
])("%s refuses half a step", async (tool, args, named) => {
	const { call } = await startMarket();
	const { error } = await call(tool, args);

	expect(error.code).toBe("request.wrong_fields");
	expect(error.message).toContain(named);
});

it("refuses an id without its market", async () => {
	const { call } = await startMarket();
	const { error } = await call("prepare_buy", { entry: "5", buyer });

	expect(error.message).toContain("Copy the whole entry");
});

it("limits the calls that can spend money more than the others", async () => {
	const { call, caller } = await startMarket();
	const prepare = () => call("prepare_buy", {});
	for (let index = 0; index < REQUESTS_PER_MINUTE.write; index++)
		await prepare();

	expect(await prepare()).toMatchObject({
		error: { code: "requests.too_many", retryAfterSeconds: 60 },
	});
	expect(await call("get_rules", {})).toHaveProperty("summary");
	caller.address = "203.0.113.2";
	expect((await prepare()).error.code).toBe("request.wrong_fields");
});

it("names the last moment when a signature is accepted, not when it ends", async () => {
	const { call, chain, payments } = await startWithForecast();
	chain.now = START - 100n;
	const order = await call("prepare_buy", { entry, buyer });
	expect(order).toMatchObject({
		now: Number(START) - 100,
		expiresAt: Number(START) - 30,
	});
	expect(order.typedData.message.validBefore).toBe(String(START - 5n));

	const second = {
		orderId: order.orderId,
		signature: await agent.signTypedData(order.typedData),
	};
	chain.now = START - 29n;
	expect(await call("prepare_buy", second)).toMatchObject({
		error: { code: "payments.too_late" },
	});
	chain.now = START - 30n;
	expect(await call("prepare_buy", second)).toMatchObject({ state: "queued" });
	expect(payments()).toHaveLength(1);
});

it("says when to repeat while the node is silent", async () => {
	const { call, chain } = await startWithForecast();
	chain.isSilent = true;
	expect(await call("prepare_buy", { entry, buyer })).toMatchObject({
		error: { code: "chain.unavailable", retryAfterSeconds: 5 },
	});
});
