import { ExactEvmScheme } from "@x402/evm";
import {
	decodePaymentResponseHeader,
	wrapFetchWithPayment,
	x402Client,
} from "@x402/fetch";
import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { privateKeyToAccount } from "viem/accounts";
import { expect, it } from "vitest";
import type { ChainClient } from "#/platform/chain/client";
import { createSqlitePaymentStore } from "../adapters/sqlite-payment-store";
import { createViemMarketReader } from "../adapters/viem-market-reader";
import type { Authorization, Order } from "../domain/order";
import type { Payment } from "../domain/payment";
import { acceptPayment } from "../usecases/accept-payment";
import { getPayment, waitForPayment } from "../usecases/get-payment";
import { quoteOrder } from "../usecases/quote-order";
import { readPayment } from "./get-payment";
import { payForCopy, payForEntry } from "./pay-order";

const deployment: Deployment = {
	chainId: 84532,
	market: `0x${"a".repeat(40)}`,
	abi: 1,
	deployBlock: 1,
	// The real USDC of Base Sepolia: the client pays with no other token by default.
	usdc: "0x036cbd53842c5426634e7929541ec2318f3dcf7e",
	priceSource: `0x${"c".repeat(40)}`,
};
// The private key 1, which everybody knows.
const signer = privateKeyToAccount(`0x${"1".padStart(64, "0")}`);
const wallet = signer.address.toLowerCase();
const commitHash = `0x${"7".repeat(64)}`;
const entryUrl = `http://localhost/api/x402/rounds/84532/${deployment.market}/1/entries`;
const purchaseUrl = `http://localhost/api/x402/entries/84532/${deployment.market}/5/purchase`;
const entryBody = { commitHash, price: "100000", collateral: "320000" };

/** `finish` is what the worker does with the payment while the request waits. */
function setup(finish?: { state: string; reason?: string }) {
	const db = openDatabase();
	const now = BigInt(Math.floor(Date.now() / 1000));
	// The signature is checked for real. An ordinary wallet needs no node for it.
	const { isSignedBy } = createViemMarketReader({
		getCode: async () => undefined,
	} as unknown as ChainClient);
	const deps = {
		findMarket: (_: number, market: string) =>
			market === deployment.market ? deployment : undefined,
		reader: {
			loadRound: async () => ({ isOpen: true, start: now + 3600n, now }),
			loadEntry: async () => ({
				roundId: 1n,
				seller: `0x${"2".repeat(40)}` as const,
				commitHash: `0x${"8".repeat(64)}` as const,
				price: 100_000n,
				hasCopies: true,
			}),
			loadEntryOf: async () => undefined,
			hasBought: async () => false,
			isSignedBy,
			loadWallet: async () => ({ balance: 10_000_000n, isNonceUsed: false }),
		},
		checkNodeKnows: async () => {},
		hasEnvelope: async () => true,
		canSendPayments: () => true,
		store: createSqlitePaymentStore(db),
		generateId: () => "pay_1",
		clock: { now: () => new Date() },
		sleep: async () => {
			if (finish)
				db.prepare(
					"UPDATE payments SET state = ?, reason = ?, entry_id = '5', tx_hash = '0xabc'",
				).run(finish.state, finish.reason ?? null);
		},
	};
	const application = {
		checkRate: () => {},
		quoteOrder: (order: Order) => quoteOrder(deps, order),
		acceptPayment: (order: Order, authorization: Authorization) =>
			acceptPayment(deps, order, authorization),
		waitForPayment: (payment: Payment) => waitForPayment(deps, payment),
		getPayment: (paymentId: string) => getPayment(deps, paymentId),
	};
	const requests: Request[] = [];
	/** Answers like the routes do. */
	const server: typeof fetch = async (input, init) => {
		const request = new Request(input, init);
		requests.push(request.clone());
		const parts = new URL(request.url).pathname.split("/");
		const [chainId, market, id] = parts.slice(4);
		return parts[3] === "rounds"
			? payForEntry(
					application,
					request,
					Promise.resolve({ chainId, market, roundId: id }),
				)
			: payForCopy(
					application,
					request,
					Promise.resolve({ chainId, market, entryId: id }),
				);
	};
	const client = new x402Client().register(
		"eip155:84532",
		new ExactEvmScheme(signer),
	);
	return {
		application,
		requests,
		server,
		pay: wrapFetchWithPayment(server, client),
		rows: () => db.prepare("SELECT * FROM payments").all(),
	};
}

const post = (body?: unknown): RequestInit => ({
	method: "POST",
	...(body ? { body: JSON.stringify(body) } : {}),
});

it("takes a payment for an entry from the ordinary x402 client", async () => {
	const { pay, rows, requests } = setup({ state: "done" });
	const response = await pay(entryUrl, post(entryBody));
	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({
		paymentId: "pay_1",
		kind: "commit",
		state: "done",
		entryId: "5",
		txHash: "0xabc",
		reason: null,
	});
	expect(
		decodePaymentResponseHeader(response.headers.get("PAYMENT-RESPONSE") ?? ""),
	).toMatchObject({
		success: true,
		payer: wallet,
		transaction: "0xabc",
		network: "eip155:84532",
	});
	expect(rows()).toMatchObject([
		{ from_address: wallet, collateral: "320000", commit_hash: commitHash },
	]);
	expect(requests).toHaveLength(2);
});

it("answers 202 when the purchase takes long, and the client does not pay twice", async () => {
	const { pay, rows, requests, application } = setup();
	const response = await pay(purchaseUrl, post());
	expect(response.status).toBe(202);
	expect(response.headers.get("PAYMENT-RESPONSE")).toBeNull();
	expect(await response.json()).toMatchObject({
		paymentId: "pay_1",
		state: "queued",
	});
	expect(requests).toHaveLength(2);
	expect(rows()).toHaveLength(1);

	const status = await readPayment(
		application,
		new Request("http://localhost/api/payments/pay_1"),
		Promise.resolve({ paymentId: "pay_1" }),
	);
	const text = await status.text();
	expect(JSON.parse(text)).toMatchObject({ state: "queued" });
	expect(text).not.toContain("signature");
});

it("answers 402 with the reason when the payment failed", async () => {
	const { pay } = setup({ state: "failed", reason: "sold_out" });
	const response = await pay(purchaseUrl, post());
	expect(response.status).toBe(402);
	expect(await response.json()).toMatchObject({
		state: "failed",
		reason: "sold_out",
	});
	expect(
		decodePaymentResponseHeader(response.headers.get("PAYMENT-RESPONSE") ?? ""),
	).toMatchObject({ success: false, errorReason: "sold_out" });
});

it("names the public address of the request in the requirements", async () => {
	const { server, rows } = setup();
	const response = await server(purchaseUrl, {
		...post(),
		headers: { host: "app.example.com", "x-forwarded-proto": "https" },
	});
	expect(response.status).toBe(402);
	const required = JSON.parse(
		Buffer.from(
			response.headers.get("PAYMENT-REQUIRED") ?? "",
			"base64",
		).toString(),
	);
	expect(required.resource.url).toBe(
		purchaseUrl.replace("http://localhost", "https://app.example.com"),
	);
	expect(required.accepts).toEqual([
		{
			scheme: "exact",
			network: "eip155:84532",
			amount: "100000",
			asset: deployment.usdc,
			payTo: deployment.market,
			maxTimeoutSeconds: 300,
			extra: { name: "USDC", version: "2" },
		},
	]);
	expect(rows()).toEqual([]);
});

it.each([
	["not base64 of JSON", "5ec4e7"],
	["a wrong shape", Buffer.from('{"x402Version":1}').toString("base64")],
])("refuses a payment header that is %s", async (_, header) => {
	const { server, rows } = setup();
	const response = await server(purchaseUrl, {
		...post(),
		headers: { "PAYMENT-SIGNATURE": header },
	});
	const text = await response.text();
	expect(response.status).toBe(400);
	expect(text).toContain("payments.wrong_header");
	expect(text).not.toContain("5ec4e7");
	expect(rows()).toEqual([]);
});

it("names what is wrong in the address and in the body", async () => {
	const { server } = setup();
	const badAddress = await server(purchaseUrl.replace("/5/", "/x/"), post());
	expect(badAddress.status).toBe(400);
	expect(await badAddress.text()).toContain("entryId");
	const badBody = await server(entryUrl, post({ ...entryBody, price: 1 }));
	expect(badBody.status).toBe(400);
	expect(await badBody.text()).toContain("price");
});

it("answers 404 for a payment that does not exist", async () => {
	const response = await readPayment(
		setup().application,
		new Request("http://localhost/api/payments/pay_2"),
		Promise.resolve({ paymentId: "pay_2" }),
	);
	expect(response.status).toBe(404);
});
