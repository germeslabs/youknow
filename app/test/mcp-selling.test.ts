import { hashForecast } from "@youknow/shared";
import { concat, encodeAbiParameters, type Hex, keccak256, slice } from "viem";
import { beforeEach, expect, it, vi } from "vitest";
import { postEnvelope } from "#/features/envelopes/api/post-envelope";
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
const forecast = {
	round,
	seller,
	probabilities: { BTC: 3800, SOL: 4900, ETH: 6200 },
};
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
		largestLossAfterMiss: "1304040",
		lossIfNotRevealed: "4800000",
		startsAt: Number(START),
		now: 5000,
		envelope: { round, probs: [6200, 4900, 3800] },
	});
	expect(order.typedData.message.value).toBe("4800000");
	expect(order.warning).toContain("SOL");
	expect(order.warning).not.toContain("ETH");
	expect(order.warning).not.toContain("BTC");
	expect(order.summary).toContain("session key");
	expect(order.summary).toContain("lose at most 1.30404 USDC");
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

type Request = {
	round: string;
	seller: string;
	probabilities: Record<string, number>;
	price?: string;
	copies?: number;
};

/** Encodes the values by a formula of the text, so a formula in a wrong order gives a wrong hash. */
function hashByText(text: string, after: string, values: object): Hex {
	const formula = text.slice(text.indexOf(after)).match(/abi\.encode\((.*?)\)/);
	const fields = (formula?.[1] ?? "").split(", ").map((field) => {
		const [type = "", name = ""] = field.split(" ");
		return { type, value: values[name as never] };
	});
	return keccak256(
		encodeAbiParameters(
			fields.map(({ type }) => ({ type })),
			fields.map(({ value }) => value),
		),
	);
}

/** What an agent does by the text of `check`, with its own request and without any function of the server. */
function isSaleOf(request: Request, answer: ReturnType<typeof JSON.parse>) {
	const { envelope, assets, typedData } = answer;
	const { message, domain } = typedData;
	const text: string = answer.check.join("\n");
	const [chainId = "", market = "", roundId = ""] = request.round.split("/");
	const price = BigInt(request.price ?? 1_000_000);
	const collateral = (price * BigInt(request.copies ?? 3) * 16n) / 10n;
	const { salt } = envelope;
	const probs = assets.map((name: string) => request.probabilities[name]);
	const commitHash = hashByText(text, "envelope.commitHash =", {
		roundId: BigInt(roundId),
		seller: request.seller,
		probs,
		salt,
	});
	const tag = text.match(/nonce = (0x[0-9a-f]{16}) /)?.[1] as Hex;
	const order = hashByText(text, "typedData.message.nonce =", {
		chainId: BigInt(chainId),
		market,
		roundId: BigInt(roundId),
		commitHash,
		price,
		collateral,
	});
	return (
		envelope.round === request.round &&
		envelope.seller.toLowerCase() === request.seller.toLowerCase() &&
		assets.length === Object.keys(request.probabilities).length &&
		String(envelope.probs) === String(probs) &&
		answer.price === String(price) &&
		answer.copies === (request.copies ?? 3) &&
		answer.collateral === String(collateral) &&
		envelope.commitHash === commitHash &&
		message.nonce === concat([tag, slice(order, 0, 24)]) &&
		message.from.toLowerCase() === request.seller.toLowerCase() &&
		message.to === market &&
		message.value === String(collateral) &&
		String(domain.chainId) === chainId
	);
}

it("gives everything to check that the sale is the one the agent asked for", async () => {
	const { call } = await startMarket();
	const request = {
		...forecast,
		probabilities: { ETH: 7500, SOL: 2500, BTC: 6000 },
		price: "1000000",
		copies: 3,
	};
	const answer = await call("prepare_commit", request);
	expect(isSaleOf(request, answer)).toBe(true);
	expect(answer.check.join()).toContain(
		"0x036CbD53842c5426634e7929541eC2318f3dCF7e",
	);
	expect(answer.summary).toContain("without it you trust this server");

	// Valid answers, but to other requests. The collateral of the second one is the same.
	for (const change of [
		{ probabilities: { ETH: 2500, SOL: 7500, BTC: 6000 } },
		{ price: "500000", copies: 6 },
	]) {
		const other = await call("prepare_commit", { ...request, ...change });
		expect(isSaleOf({ ...request, ...change }, other)).toBe(true);
		expect(isSaleOf(request, other)).toBe(false);
	}
});

it("does not tell whether the same forecast was prepared before", async () => {
	const { call } = await startMarket();
	const first = await call("prepare_commit", forecast);
	const again = await call("prepare_commit", forecast);

	expect(again.state).toBe("sign");
	expect(again.envelope.salt).not.toBe(first.envelope.salt);
	expect(again.envelope.commitHash).not.toBe(first.envelope.commitHash);
});

it("shares the 100 unused forecasts with the API for the same client network", async () => {
	const { application, call, caller, envelopes } = await startMarket();
	caller.address = "2001:db8::1";
	const post = (index: number) =>
		postEnvelope(
			application,
			new Request("http://localhost/api/envelopes", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					"x-forwarded-for": `192.0.2.${index}, 2001:db8::2`,
				},
				body: JSON.stringify({
					...sold,
					roundId: "1",
					probs: [6200, 4900, 3800 + index],
				}),
			}),
		);
	// Each first call gets a fresh salt, even for the same forecast.
	for (let i = 0; i < 22; i++)
		expect((await call("prepare_commit", forecast)).state).toBe("sign");
	for (let i = 0; i < 78; i++) expect((await post(i)).status).toBe(200);
	const refused = await post(78);
	expect(refused.status).toBe(429);
	const error = { code: "envelopes.too_many_unused" };
	expect(await refused.json()).toMatchObject({ error });
	expect(await call("prepare_commit", forecast)).toMatchObject({ error });
	expect((await post(0)).status).toBe(200);
	expect(envelopes()).toHaveLength(100);
	caller.address = "2001:db8:0:1::1";
	expect((await call("prepare_commit", forecast)).state).toBe("sign");
	expect(envelopes()).toHaveLength(101);
	expect(log.join()).not.toContain("2001:db8");
});

it("takes the price and the copies of the seller", async () => {
	const { call } = await startMarket();
	expect(
		await call("prepare_commit", { ...forecast, price: "500000", copies: 10 }),
	).toMatchObject({ price: "500000", copies: 10, collateral: "8000000" });
});

it("sells at the lowest price", async () => {
	const { call } = await startMarket();
	expect(
		await call("prepare_commit", { ...forecast, price: "10000" }),
	).toMatchObject({ price: "10000", collateral: "48000" });
});

it.each([
	[
		"62 instead of 6200",
		{ probabilities: { ETH: 62, SOL: 4500, BTC: 5800 } },
		"62% is",
	],
	[
		"a share of one",
		{ probabilities: { ETH: 0.62, SOL: 4500, BTC: 5800 } },
		"62% is",
	],
	[
		"a missing asset",
		{ probabilities: { ETH: 6200, SOL: 4500 } },
		"ETH, SOL, BTC",
	],
	["1 instead of 1 USDC", { price: "1" }, "1 USDC is 1000000"],
	["a price below 0.01 USDC", { price: "9995" }, "0.01 USDC"],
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
