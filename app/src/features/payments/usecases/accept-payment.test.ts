import { commitNonce, type Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import { createNodeCheck } from "#/platform/chain/node-check";
import { createSqlitePaymentStore } from "../adapters/sqlite-payment-store";
import type { Authorization, BuyOrder, CommitOrder } from "../domain/order";
import type { MarketReader } from "../ports/market-reader";
import { acceptPayment } from "./accept-payment";
import { waitForPayment } from "./get-payment";
import { quoteOrder } from "./quote-order";

const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const bytes32 = (digit: string) => `0x${digit.repeat(64)}` as const;
const START = 1000n;
const deployment: Deployment = {
	chainId: 84532,
	market: address("a"),
	abi: 1,
	deployBlock: 1,
	usdc: address("b"),
	priceSource: address("c"),
};
const wallet = address("1");
const commit: CommitOrder = {
	kind: "commit",
	chainId: 84532,
	market: deployment.market,
	roundId: 1n,
	commitHash: bytes32("7"),
	price: 1_000_000n,
	collateral: 4_800_000n,
};
const buy: BuyOrder = {
	kind: "buy",
	chainId: 84532,
	market: deployment.market,
	entryId: 5n,
};
const signed: Authorization = {
	from: wallet,
	to: deployment.market,
	value: commit.collateral,
	validAfter: 0n,
	validBefore: 900n,
	nonce: commitNonce(commit),
	signature: "0x5ec4e7",
};
const signedBuy = { ...signed, value: 1_000_000n, nonce: bytes32("1") };

function setup(
	options: {
		now?: bigint;
		isOpen?: boolean;
		hasCopies?: boolean;
		hasEnvelope?: boolean;
		canSendPayments?: boolean;
		isSigned?: boolean;
		balance?: bigint;
		isNonceUsed?: boolean;
		hasBought?: boolean;
		entryOf?: { entryId: bigint; commitHash: `0x${string}` };
	} = {},
) {
	const db = openDatabase();
	const envelopeQuestions: unknown[] = [];
	const reader: MarketReader = {
		loadRound: async (_, roundId) =>
			roundId === 1n
				? {
						isOpen: options.isOpen ?? true,
						start: START,
						now: options.now ?? 500n,
					}
				: undefined,
		loadEntry: async (_, entryId) =>
			entryId === 5n
				? {
						roundId: 1n,
						seller: address("2"),
						commitHash: bytes32("8"),
						price: 1_000_000n,
						hasCopies: options.hasCopies ?? true,
					}
				: undefined,
		loadEntryOf: async () => options.entryOf,
		hasBought: async () => options.hasBought ?? false,
		isSignedBy: async () => options.isSigned ?? true,
		loadWallet: async () => ({
			balance: options.balance ?? 10_000_000n,
			isNonceUsed: options.isNonceUsed ?? false,
		}),
	};
	let ids = 0;
	const deps = {
		findMarket: (_: number, market: string) =>
			market === deployment.market ? deployment : undefined,
		reader,
		checkNodeKnows: createNodeCheck(db),
		hasEnvelope: async (question: unknown) => {
			envelopeQuestions.push(question);
			return options.hasEnvelope ?? true;
		},
		canSendPayments: () => options.canSendPayments ?? true,
		store: createSqlitePaymentStore(db),
		generateId: () => `pay_${++ids}`,
		clock: { now: () => new Date(0) },
	};
	return {
		db,
		deps,
		envelopeQuestions,
		rows: () => db.prepare("SELECT * FROM payments").all(),
		finish: (state: string, entryId = "9") =>
			db
				.prepare("UPDATE payments SET state = ?, entry_id = ?")
				.run(state, entryId),
	};
}

it("queues a payment for an entry with everything the worker needs", async () => {
	const { deps, rows, envelopeQuestions } = setup();
	expect(await acceptPayment(deps, commit, signed)).toEqual({
		paymentId: "pay_1",
		kind: "commit",
		state: "queued",
		entryId: null,
		txHash: null,
		reason: null,
	});
	expect(rows()).toMatchObject([
		{
			round_id: "1",
			entry_id: null,
			commit_hash: commit.commitHash,
			price: "1000000",
			collateral: "4800000",
			from_address: wallet,
			valid_after: 0,
			valid_before: 900,
			nonce: signed.nonce,
			signature: signed.signature,
			state: "queued",
		},
	]);
	// The forecast must be of the wallet that pays, otherwise it could never be revealed.
	expect(envelopeQuestions).toMatchObject([{ seller: wallet, roundId: 1n }]);
});

it("queues a payment for a copy", async () => {
	const { deps, rows, envelopeQuestions } = setup();
	await acceptPayment(deps, buy, signedBuy);
	expect(rows()).toMatchObject([
		{
			kind: "buy",
			round_id: "1",
			entry_id: "5",
			collateral: null,
			// Whose forecast it is: the entry id can get another one after a chain reorganization.
			commit_hash: bytes32("8"),
			seller: address("2"),
			price: "1000000",
		},
	]);
	expect(envelopeQuestions).toMatchObject([{ seller: address("2") }]);
});

it("returns the same payment for the same signature, also after the start and with the worker stopped", async () => {
	const { deps, rows } = setup();
	const first = await acceptPayment(deps, commit, signed);
	const late = setup({ now: START + 50n }).deps.reader;
	const again = await acceptPayment(
		{ ...deps, reader: late, canSendPayments: () => false },
		commit,
		signed,
	);
	expect(again).toEqual(first);
	expect(rows()).toHaveLength(1);
});

it("returns the payment for its signature whatever has happened to the entry", async () => {
	const { deps, rows } = setup();
	const first = await acceptPayment(deps, buy, signedBuy);
	const loadEntry = async () => undefined;
	const reader = { ...deps.reader, loadEntry };
	expect(await acceptPayment({ ...deps, reader }, buy, signedBuy)).toEqual(
		first,
	);
	expect(rows()).toHaveLength(1);
});

it("does not take a payment for the old forecast of an entry for the new one", async () => {
	const { deps, rows } = setup();
	await acceptPayment(deps, buy, signedBuy);
	const before = await deps.reader.loadEntry(deployment, 5n);
	if (!before) throw new Error("No entry");
	for (const change of [
		{ commitHash: bytes32("9") },
		{ seller: address("3") },
		{ price: 2_000_000n },
	]) {
		const entry = { ...before, ...change };
		const loadEntry = async () => entry;
		await expect(
			acceptPayment({ ...deps, reader: { ...deps.reader, loadEntry } }, buy, {
				...signedBuy,
				value: entry.price,
				nonce: bytes32("2"),
			}),
		).rejects.toMatchObject({ code: "payments.order_in_progress" });
	}
	expect(rows()).toHaveLength(1);
});

it("does not answer a new price with the payment at the old one when the nonce is the same", async () => {
	const { deps, rows, finish } = setup();
	const first = await acceptPayment(deps, buy, signedBuy);
	const before = await deps.reader.loadEntry(deployment, 5n);
	if (!before) throw new Error("No entry");
	const loadEntry = async () => ({ ...before, price: 2_000_000n });
	const later = { ...deps, reader: { ...deps.reader, loadEntry } };
	const signedAgain = { ...signedBuy, value: 2_000_000n };

	await expect(acceptPayment(later, buy, signedAgain)).rejects.toMatchObject({
		code: "payments.order_in_progress",
	});
	// An exact repeat still finds its payment.
	expect(await acceptPayment(later, buy, signedBuy)).toEqual(first);
	expect(rows()).toHaveLength(1);

	// The failed payment took nothing, so the new price can be paid.
	finish("failed", "5");
	const second = await acceptPayment(later, buy, signedAgain);
	expect(second).toMatchObject({ state: "queued" });
	expect(second.paymentId).not.toBe(first.paymentId);
	// Each signature leads to its own payment.
	expect(await acceptPayment(later, buy, signedBuy)).toMatchObject({
		paymentId: first.paymentId,
		state: "failed",
	});
	expect(await acceptPayment(later, buy, signedAgain)).toEqual(second);
	expect(rows()).toMatchObject([{ price: "1000000" }, { price: "2000000" }]);
});

it("notices the new price also when both requests arrive together", async () => {
	const { deps, rows } = setup();
	const before = await deps.reader.loadEntry(deployment, 5n);
	if (!before) throw new Error("No entry");
	const loadEntry = async () => ({ ...before, price: 2_000_000n });
	const later = { ...deps, reader: { ...deps.reader, loadEntry } };
	const answers = await Promise.allSettled([
		acceptPayment(deps, buy, signedBuy),
		acceptPayment(later, buy, { ...signedBuy, value: 2_000_000n }),
	]);
	expect(answers).toMatchObject([
		{ status: "fulfilled" },
		{ status: "rejected", reason: { code: "payments.order_in_progress" } },
	]);
	expect(rows()).toHaveLength(1);
});

it("stores one payment for two signatures of one order that arrive together", async () => {
	const { deps, rows } = setup();
	const answers = await Promise.all([
		acceptPayment(deps, commit, signed),
		acceptPayment(deps, commit, { ...signed, validBefore: 899n }),
		acceptPayment(deps, commit, signed),
	]);
	expect(new Set(answers.map((answer) => answer.paymentId)).size).toBe(1);
	expect(rows()).toHaveLength(1);
});

it("stores one payment for two purchases with different nonces that arrive together", async () => {
	const { deps, rows } = setup();
	const answers = await Promise.all([
		acceptPayment(deps, buy, signedBuy),
		acceptPayment(deps, buy, { ...signedBuy, nonce: bytes32("2") }),
	]);
	expect(answers[1]).toEqual(answers[0]);
	expect(rows()).toHaveLength(1);
});

it("lets a participant pay again after a failure, but not with the old signature", async () => {
	const { deps, rows, finish } = setup();
	await acceptPayment(deps, buy, signedBuy);
	finish("failed", "5");
	expect(await acceptPayment(deps, buy, signedBuy)).toMatchObject({
		paymentId: "pay_1",
		state: "failed",
	});
	expect(
		await acceptPayment(deps, buy, { ...signedBuy, nonce: bytes32("2") }),
	).toMatchObject({ state: "queued" });
	expect(rows()).toHaveLength(2);
});

it("lets a seller sign the same entry again after a failure, and keeps the old payment", async () => {
	const { deps, rows, finish } = setup();
	const later = { ...signed, validBefore: 950n };
	const first = await acceptPayment(deps, commit, signed);
	expect(await acceptPayment(deps, commit, later)).toEqual(first);
	finish("failed");
	expect(await acceptPayment(deps, commit, signed)).toMatchObject({
		paymentId: "pay_1",
		state: "failed",
	});
	const second = await acceptPayment(deps, commit, later);
	expect(second).toMatchObject({ state: "queued" });
	expect(second.paymentId).not.toBe("pay_1");
	// Now the old signature leads to the payment that can still succeed.
	expect(await acceptPayment(deps, commit, signed)).toEqual(second);
	expect(rows()).toMatchObject([
		{ id: "pay_1", state: "failed", nonce: signed.nonce },
		{ state: "queued", nonce: signed.nonce, valid_before: 950 },
	]);
});

it("takes a seller's payment only for the entry it was signed for, and never for a copy", async () => {
	const { deps, rows } = setup();
	const wrong = { code: "payments.wrong_nonce" };
	for (const order of [
		{ ...commit, commitHash: bytes32("9") },
		{ ...commit, price: 2_000_000n },
		buy,
	])
		await expect(acceptPayment(deps, order, signed)).rejects.toMatchObject(
			wrong,
		);
	await expect(
		acceptPayment(deps, commit, { ...signed, nonce: bytes32("1") }),
	).rejects.toMatchObject(wrong);
	expect(rows()).toEqual([]);
});

it("refuses the same signature for another order", async () => {
	const { deps } = setup();
	const other = { ...buy, entryId: 6n };
	await acceptPayment(deps, buy, signedBuy);
	await expect(acceptPayment(deps, other, signedBuy)).rejects.toMatchObject({
		code: "payments.signature_used",
	});
});

it("refuses a second forecast in the same round", async () => {
	const { deps, finish } = setup();
	const other = { ...commit, commitHash: bytes32("9") };
	const otherSigned = { ...signed, nonce: commitNonce(other) };
	await acceptPayment(deps, commit, signed);
	await expect(acceptPayment(deps, other, otherSigned)).rejects.toMatchObject({
		code: "payments.order_in_progress",
	});
	finish("done");
	await expect(acceptPayment(deps, other, otherSigned)).rejects.toMatchObject({
		code: "payments.already_committed",
	});
});

it("takes nothing when the contract already has the entry or the purchase", async () => {
	const bought = setup({ hasBought: true });
	expect(await acceptPayment(bought.deps, buy, signedBuy)).toMatchObject({
		paymentId: null,
		state: "done",
		entryId: "5",
	});
	const same = { entryId: 3n, commitHash: commit.commitHash };
	const committed = setup({ entryOf: same });
	expect(await acceptPayment(committed.deps, commit, signed)).toMatchObject({
		state: "done",
		entryId: "3",
	});
	const other = setup({ entryOf: { ...same, commitHash: bytes32("9") } });
	await expect(acceptPayment(other.deps, commit, signed)).rejects.toMatchObject(
		{ code: "payments.already_committed" },
	);
	expect([...bought.rows(), ...committed.rows(), ...other.rows()]).toEqual([]);
});

it.each([
	["another payee", {}, { to: address("9") }, "payments.wrong_payment"],
	["another amount", {}, { value: 1n }, "payments.wrong_payment"],
	["a bad signature", { isSigned: false }, {}, "payments.bad_signature"],
	["an expired one", {}, { validBefore: 500n }, "payments.expired"],
	["one for later", {}, { validAfter: 500n }, "payments.not_valid_yet"],
	[
		"one that outlives the start",
		{},
		{ validBefore: 1001n },
		"payments.valid_too_long",
	],
	[
		"one without an end",
		{},
		{ validBefore: 2n ** 63n },
		"payments.valid_too_long",
	],
	[
		"one that never starts",
		{},
		{ validAfter: 2n ** 63n },
		"payments.not_valid_yet",
	],
	["a used one", { isNonceUsed: true }, {}, "payments.used"],
	["an empty wallet", { balance: 4_799_999n }, {}, "payments.too_little_usdc"],
	["no forecast", { hasEnvelope: false }, {}, "payments.no_forecast"],
	["a silent worker", { canSendPayments: false }, {}, "payments.paused"],
	[
		"59 seconds before the start",
		{ now: 941n },
		{ validBefore: 990n },
		"payments.too_late",
	],
	["a round that is over", { isOpen: false }, {}, "payments.too_late"],
])("stores nothing for %s", async (_, options, change, code) => {
	const { deps, rows } = setup(options);
	await expect(
		acceptPayment(deps, commit, { ...signed, ...change }),
	).rejects.toMatchObject({ code });
	expect(rows()).toHaveLength(0);
});

it("closes entries 60 seconds and purchases 30 seconds before the start", async () => {
	await quoteOrder(setup({ now: 940n }).deps, commit);
	await quoteOrder(setup({ now: 970n }).deps, buy);
	await expect(
		quoteOrder(setup({ now: 971n }).deps, buy),
	).rejects.toMatchObject({ code: "payments.too_late" });
});

it("tells the price and how long a signature may live", async () => {
	expect(await quoteOrder(setup({ now: 500n }).deps, commit)).toMatchObject({
		amount: commit.collateral,
		payTo: deployment.market,
		usdc: deployment.usdc,
		validUntil: 800n,
	});
	expect(await quoteOrder(setup({ now: 900n }).deps, buy)).toMatchObject({
		amount: 1_000_000n,
		validUntil: 995n,
	});
});

it.each([
	[
		"a price that is not a multiple of 5",
		{ price: 1_000_001n },
		"payments.bad_price",
	],
	["a price below 0.01 USDC", { price: 9_995n }, "payments.bad_price"],
	["a free entry", { price: 0n }, "payments.bad_price"],
	[
		"collateral below one copy",
		{ collateral: 1_599_999n },
		"payments.bad_collateral",
	],
	["an unknown market", { market: address("d") }, "payments.unknown_market"],
	["an unknown round", { roundId: 2n }, "payments.unknown_round"],
])("asks for no signature for %s", async (_, change, code) => {
	await expect(
		quoteOrder(setup().deps, { ...commit, ...change }),
	).rejects.toMatchObject({ code });
});

it("takes the lowest price of 0.01 USDC", async () => {
	const lowest = { ...commit, price: 10_000n, collateral: 16_000n };
	expect(await quoteOrder(setup().deps, lowest)).toMatchObject({
		amount: 16_000n,
	});
});

it("still sells a cheaper entry that was made directly in the contract", async () => {
	const { deps } = setup();
	const entry = await deps.reader.loadEntry(deployment, buy.entryId);
	if (!entry) throw new Error("The test has no entry");
	const loadEntry = async () => ({ ...entry, price: 5n });
	expect(
		await quoteOrder({ ...deps, reader: { ...deps.reader, loadEntry } }, buy),
	).toMatchObject({ amount: 5n });
});

it("asks for no signature when every copy is sold or the entry does not exist", async () => {
	await expect(
		quoteOrder(setup({ hasCopies: false }).deps, buy),
	).rejects.toMatchObject({ code: "payments.sold_out" });
	await expect(
		quoteOrder(setup().deps, { ...buy, entryId: 6n }),
	).rejects.toMatchObject({ code: "payments.unknown_entry" });
});

it("asks to repeat when the node is behind and does not know what the worker has seen", async () => {
	const { db, deps, rows } = setup();
	const insert = db.prepare(
		"INSERT INTO events VALUES (84532, ?, 1, 0, ?, 0, ?, ?, ?, ?, '{}')",
	);
	const see = (
		tx: string,
		name: string,
		roundId: string,
		entryId: string | null,
		account: string | null,
	) => insert.run(deployment.market, tx, name, roundId, entryId, account);
	see("0x1", "RoundOpened", "2", null, null);
	see("0x2", "ForecastCommitted", "2", "6", address("2"));
	await expect(
		acceptPayment(
			deps,
			{ ...commit, roundId: 2n },
			{ ...signed, nonce: commitNonce({ ...commit, roundId: 2n }) },
		),
	).rejects.toMatchObject({ kind: "unavailable", code: "chain.behind" });
	await expect(
		acceptPayment(deps, { ...buy, entryId: 6n }, signedBuy),
	).rejects.toMatchObject({ code: "chain.behind" });
	expect(rows()).toEqual([]);

	// The entry and the round are known, but not what this wallet has made. Somebody else's does not matter.
	const other = { ...signedBuy, from: address("3") };
	see("0x3", "ForecastBought", "1", "5", wallet);
	see("0x4", "ForecastCommitted", "1", "7", wallet);
	for (const attempt of [
		acceptPayment(deps, buy, signedBuy),
		acceptPayment(deps, commit, signed),
	])
		await expect(attempt).rejects.toMatchObject({ code: "chain.behind" });
	expect(rows()).toEqual([]);
	await acceptPayment(deps, buy, other);
	expect(rows()).toHaveLength(1);
});

it("waits for the result, and at most 20 seconds", async () => {
	const { deps, finish } = setup();
	const payment = await acceptPayment(deps, commit, signed);
	let slept = 0;
	const sleep = async (ms: number) => {
		slept += ms;
	};
	expect(await waitForPayment({ ...deps, sleep }, payment)).toMatchObject({
		state: "queued",
	});
	expect(slept).toBe(20_000);

	const finishing = async () => {
		finish("done");
	};
	expect(
		await waitForPayment({ ...deps, sleep: finishing }, payment),
	).toMatchObject({ state: "done", entryId: "9" });
});
