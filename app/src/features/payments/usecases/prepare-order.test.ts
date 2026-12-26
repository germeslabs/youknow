import { commitNonce, type Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { privateKeyToAccount } from "viem/accounts";
import { expect, it } from "vitest";
import type { ChainClient } from "#/platform/chain/client";
import { createSqliteOrderStore } from "../adapters/sqlite-order-store";
import { createSqlitePaymentStore } from "../adapters/sqlite-payment-store";
import { createViemMarketReader } from "../adapters/viem-market-reader";
import type { CommitOrder, Order } from "../domain/order";
import type { TypedData } from "../domain/prepared-order";
import { prepareOrder, submitOrder } from "./prepare-order";

const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const deployment: Deployment = {
	chainId: 84532,
	market: address("a"),
	abi: 1,
	deployBlock: 1,
	usdc: address("b"),
	priceSource: address("c"),
};
const account = (key: string) =>
	privateKeyToAccount(`0x${key.padStart(64, "0")}`);
// The private keys 1 and 2, which everybody knows.
const signer = account("1");
const stranger = account("2");
const wallet = signer.address.toLowerCase() as `0x${string}`;
const market = { chainId: 84532, market: deployment.market };
const commit: CommitOrder = {
	kind: "commit",
	...market,
	roundId: 1n,
	commitHash: `0x${"7".repeat(64)}`,
	price: 1_000_000n,
	collateral: 4_800_000n,
};
const buy: Order = { kind: "buy", ...market, entryId: 5n };

function setup() {
	const db = openDatabase();
	const chain = {
		now: 500n,
		canSend: true,
		balance: 10_000_000n,
		hasCopies: true,
		entry: {
			roundId: 1n,
			seller: address("2"),
			commitHash: `0x${"8".repeat(64)}` as `0x${string}`,
			price: 1_000_000n,
		},
	};
	// The signature is checked for real. An ordinary wallet needs no node for it.
	const { isSignedBy } = createViemMarketReader({
		getCode: async () => undefined,
	} as unknown as ChainClient);
	let ids = 0;
	const nonces: `0x${string}`[] = [];
	const deps = {
		findMarket: () => deployment,
		reader: {
			loadRound: async () => ({ isOpen: true, start: 1000n, now: chain.now }),
			loadEntry: async () => ({
				...chain.entry,
				hasCopies: chain.hasCopies,
			}),
			loadEntryOf: async () => undefined,
			hasBought: async () => false,
			isSignedBy,
			loadWallet: async () => ({ balance: chain.balance, isNonceUsed: false }),
		},
		checkNodeKnows: async () => {},
		hasEnvelope: async ({ seller }: { seller?: string }) =>
			seller === wallet || seller === address("2"),
		canSendPayments: () => chain.canSend,
		store: createSqlitePaymentStore(db),
		orders: createSqliteOrderStore(db),
		generateId: (prefix?: string) => `${prefix}_${++ids}`,
		generateNonce: () =>
			nonces.shift() ?? (`0x${String(++ids).padStart(64, "0")}` as const),
		clock: { now: () => new Date(0) },
	};
	return {
		chain,
		nonces,
		prepare: (order: Order, from = wallet) => prepareOrder(deps, order, from),
		submit: (orderId: string, signature: `0x${string}`) =>
			submitOrder(deps, orderId, signature),
		fail: () => db.exec("UPDATE payments SET state = 'failed'"),
		payments: () => db.prepare("SELECT * FROM payments").all(),
		orders: () => db.prepare("SELECT * FROM orders").all(),
	};
}

/** Signs what an agent gets as JSON. */
const sign = (typedData: TypedData, by = signer) =>
	by.signTypedData(JSON.parse(JSON.stringify(typedData)));

it.each([
	[
		"an entry",
		commit,
		{ collateral: "4800000", commit_hash: `0x${"7".repeat(64)}` },
	],
	[
		"a copy",
		buy,
		{
			price: "1000000",
			entry_id: "5",
			seller: address("2"),
			commit_hash: `0x${"8".repeat(64)}`,
		},
	],
])("turns a signed order for %s into one payment", async (_, order, row) => {
	const { prepare, submit, payments } = setup();
	const { orderId, typedData } = await prepare(order);
	const signature = await sign(typedData);
	const first = await submit(orderId, signature);
	expect(first).toMatchObject({ state: "queued", kind: order.kind });
	expect(await submit(orderId, signature)).toEqual(first);
	expect(payments()).toHaveLength(1);
	expect(payments()).toMatchObject([
		{ ...row, from_address: wallet, round_id: "1", valid_before: 800 },
	]);
});

it("never gives a purchase a nonce that looks like one of an entry", async () => {
	const { prepare, nonces } = setup();
	const good = `0x${"3".repeat(64)}` as const;
	nonces.push(commitNonce(commit), good);
	const { authorization } = await prepare(buy);
	expect(authorization.nonce).toBe(good);
});

it("returns the payment after the order has expired and the round has started", async () => {
	const { prepare, submit, chain } = setup();
	const { orderId, typedData } = await prepare(buy);
	const signature = await sign(typedData);
	const first = await submit(orderId, signature);
	chain.now = 2000n;
	chain.canSend = false;
	expect(await submit(orderId, signature)).toEqual(first);
});

it.each([
	["round", { roundId: 2n }],
	[
		"forecast in the same round",
		{ commitHash: `0x${"9".repeat(64)}` as const },
	],
	["seller with the same hash", { seller: wallet }],
	["price", { price: 2_000_000n }],
])(
	"takes nothing when the entry has another %s after a reorganization",
	async (_, change) => {
		const { prepare, submit, chain, payments } = setup();
		const { orderId, typedData } = await prepare(buy);
		const signature = await sign(typedData);
		const before = chain.entry;
		chain.entry = { ...before, ...change };
		await expect(submit(orderId, signature)).rejects.toMatchObject({
			kind: "conflict",
			code: "payments.order_changed",
		});
		expect(payments()).toEqual([]);

		// The first forecast is back: the same order works, and a later change does not hide its payment.
		chain.entry = before;
		const payment = await submit(orderId, signature);
		chain.entry = { ...before, ...change };
		expect(await submit(orderId, signature)).toEqual(payment);
		expect(payments()).toHaveLength(1);
	},
);

it("refuses an expired order that was never paid", async () => {
	const { prepare, submit, chain, payments } = setup();
	const { orderId, typedData } = await prepare(buy);
	chain.now = 800n;
	await expect(submit(orderId, await sign(typedData))).rejects.toMatchObject({
		code: "payments.expired",
	});
	expect(payments()).toEqual([]);
});

it("makes a new order every time, but one payment", async () => {
	const { prepare, submit, payments } = setup();
	const one = await prepare(buy);
	const two = await prepare(buy);
	expect(two.orderId).not.toBe(one.orderId);
	const first = await submit(one.orderId, await sign(one.typedData));
	expect(await submit(two.orderId, await sign(two.typedData))).toEqual(first);
	expect(payments()).toHaveLength(1);
});

it("lets a seller prepare the same entry again after its payment has failed", async () => {
	const { prepare, submit, fail, chain, payments } = setup();
	const one = await prepare(commit);
	expect(one.authorization.nonce).toBe(commitNonce(commit));
	const signature = await sign(one.typedData);
	const first = await submit(one.orderId, signature);
	fail();
	chain.now = 600n;
	const two = await prepare(commit);
	expect(two.authorization.nonce).toBe(one.authorization.nonce);
	const second = await submit(two.orderId, await sign(two.typedData));
	expect(second).toMatchObject({ state: "queued" });
	expect(second.paymentId).not.toBe(first.paymentId);
	expect(payments()).toHaveLength(2);
});

it("refuses the signature of another wallet or another order", async () => {
	const { prepare, submit, payments } = setup();
	const one = await prepare(buy);
	const two = await prepare(commit);
	for (const signature of [
		await sign(one.typedData, stranger),
		await sign(two.typedData),
	])
		await expect(submit(one.orderId, signature)).rejects.toMatchObject({
			code: "payments.bad_signature",
		});
	await expect(submit("order_x", "0x12")).rejects.toMatchObject({
		code: "payments.unknown_order",
	});
	expect(payments()).toEqual([]);
});

it.each<[string, Partial<ReturnType<typeof setup>["chain"]>, string]>([
	["payments are paused", { canSend: false }, "payments.paused"],
	["it is too late", { now: 971n }, "payments.too_late"],
	["every copy is sold", { hasCopies: false }, "payments.sold_out"],
	["the wallet is poor", { balance: 5n }, "payments.too_little_usdc"],
])("prepares nothing when %s", async (_, change, code) => {
	const { prepare, chain, orders } = setup();
	Object.assign(chain, change);
	await expect(prepare(buy)).rejects.toMatchObject({ code });
	expect(orders()).toEqual([]);
});

it("prepares no entry for a wallet that has not submitted the forecast", async () => {
	const { prepare, orders } = setup();
	await expect(prepare(commit, address("9"))).rejects.toMatchObject({
		code: "payments.no_forecast",
	});
	expect(orders()).toEqual([]);
});
