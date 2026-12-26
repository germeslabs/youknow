import { ExactEvmScheme } from "@x402/evm";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import {
	assetScore,
	feeds,
	hashForecast,
	openForecastMessage,
	SCORE_SCALE,
} from "@youknow/shared";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { payForCopy } from "#/features/payments/api/pay-order";
import type { Order } from "#/features/payments/domain/order";
import { type LocalMarket, startLocalMarket } from "./local-market";

type Hex = `0x${string}`;
/** `address` is the wallet; `key` signs for it. A smart wallet has the address of its contract. */
type Participant = { address: Hex; key: ReturnType<typeof createKey> };

const PRICE = 1_000_000n;
/** Enough for one copy: 1.6 of the price. */
const COLLATERAL = 1_600_000n;
const DURATION = 3_300n;
const REVEAL_WINDOW = 3_600n;
const VOID_DELAY = 21_600n;
const assets = feeds.map(({ id }) => id);
/** The contract reads zero as the US dollar. */
const DOLLAR = `0x${"0".repeat(64)}`;
const ROUND = 1n;

const createKey = () => privateKeyToAccount(generatePrivateKey());
let local: LocalMarket;

beforeEach(async () => {
	local = await startLocalMarket();
}, 60_000);
afterEach(() => local?.stop(), 30_000);

async function join(money: bigint, isSmart = false): Promise<Participant> {
	const key = createKey();
	const address = isSmart
		? await local.deploySmartWallet(key.address)
		: (key.address.toLowerCase() as Hex);
	await local.send("usdc", "mint", [address, money]);
	return { address, key };
}

/** The way of MCP: the agent signs a prepared order. */
async function payPrepared(order: Order, { address, key }: Participant) {
	const { application } = local;
	const { orderId, typedData } = await application.prepareOrder(order, address);
	const signature = await key.signTypedData(typedData as never);
	const payment = await application.submitOrder(orderId, signature);
	return donePayment(payment.paymentId);
}

async function donePayment(paymentId: string | null) {
	if (!paymentId) throw new Error("There is no payment");
	return vi.waitFor(
		async () => {
			const payment = await local.application.getPayment(paymentId);
			expect(payment.state, payment.reason ?? "").toBe("done");
			return payment;
		},
		{ timeout: 20_000, interval: 200 },
	);
}

/** Gives the forecast to the server and pays for the entry. Returns the id of the entry. */
async function sell(seller: Participant, probs: number[]): Promise<bigint> {
	const { chainId, market } = local.deployment;
	const { commitHash } = await local.application.submitEnvelope({
		chainId,
		market,
		roundId: ROUND,
		seller: seller.address,
		probs,
	});
	const { entryId } = await payPrepared(
		{
			kind: "commit",
			chainId,
			market,
			roundId: ROUND,
			commitHash,
			price: PRICE,
			collateral: COLLATERAL,
		},
		seller,
	);
	if (!entryId) throw new Error("The payment is done and has no entry");
	return BigInt(entryId);
}

/** The way of x402: an ordinary client pays by itself. */
async function buyByX402(entryId: bigint, { address, key }: Participant) {
	const { chainId, market } = local.deployment;
	const server: typeof fetch = async (input, init) =>
		payForCopy(
			local.application,
			new Request(input, init),
			Promise.resolve({
				chainId: String(chainId),
				market,
				entryId: String(entryId),
			}),
		);
	// The client knows only the real USDC, and here it is a test token.
	const client = new x402Client().setSpendControls(false).register(
		`eip155:${chainId}`,
		new ExactEvmScheme({
			address,
			signTypedData: (data) => key.signTypedData(data as never),
		}),
	);
	const response = await wrapFetchWithPayment(server, client)(
		"http://localhost/purchase",
		{ method: "POST" },
	);
	const { paymentId } = await response.json();
	expect([200, 202]).toContain(response.status);
	return donePayment(paymentId);
}

async function open(entryId: bigint, { address, key }: Participant) {
	const { chainId, market } = local.deployment;
	const request = {
		chainId,
		market,
		entryId,
		buyer: address,
		expiresAt: Number(await local.now()) + 120,
	};
	const signature = await key.signMessage({
		message: openForecastMessage(request),
	});
	return local.application.openForecast({ ...request, signature });
}

const claimsOf = async ({ address }: Participant) =>
	(await local.application.listClaims(address)).items;

it("sells, delivers, settles and pays a round on the real contract with the real worker", async () => {
	const { application, deployment, send, moveTo, balanceOf } = local;
	const { chainId, market } = deployment;
	const start = (await local.now()) + 3_600n;
	await send("market", "openRound", [
		start,
		DURATION,
		assets,
		DOLLAR,
		REVEAL_WINDOW,
		VOID_DELAY,
	]);
	const good = await join(COLLATERAL);
	const bad = await join(COLLATERAL, true);
	const buyer = await join(PRICE);
	const smartBuyer = await join(PRICE, true);
	// The worker says that it can send, and only then the site takes payments.
	await vi.waitFor(
		async () => expect(await application.canSendPayments()).toBe(true),
		{ timeout: 20_000 },
	);

	const up = assets.map(() => 8_000);
	const down = assets.map(() => 2_000);
	const goodEntry = await sell(good, up);
	const badEntry = await sell(bad, down);
	await buyByX402(goodEntry, buyer);
	await payPrepared(
		{ kind: "buy", chainId, market, entryId: badEntry },
		smartBuyer,
	);
	expect(await balanceOf(buyer.address)).toBe(0n);
	expect(await balanceOf(smartBuyer.address)).toBe(0n);
	await expect(open(goodEntry, buyer)).rejects.toMatchObject({
		code: "envelopes.round_not_started",
	});

	await moveTo(start);
	await expect(open(goodEntry, smartBuyer)).rejects.toMatchObject({
		code: "envelopes.not_bought",
	});
	const delivered = [
		{ entryId: goodEntry, envelope: await open(goodEntry, buyer), probs: up },
		{
			entryId: badEntry,
			envelope: await open(badEntry, smartBuyer),
			probs: down,
		},
	];

	const end = start + DURATION;
	for (const [time, price] of [
		[start, 100n],
		[end, 101n],
	] as const) {
		const quote = { price, expo: -8, publishTime: time };
		await send("prices", "setPrices", [time, assets.map(() => quote)]);
	}
	await moveTo(end);
	await send("market", "settleRound", [ROUND, [], []]);
	for (const { entryId, envelope, probs } of delivered) {
		// Compared without printing: a forecast stays out of test output.
		expect(String(envelope.probs) === String(probs)).toBe(true);
		const { commitHash } = await application.readEntry({
			chainId,
			market,
			entryId,
		});
		expect(hashForecast(envelope)).toBe(commitHash);
		await send("market", "revealForecast", [
			entryId,
			envelope.probs,
			envelope.salt,
		]);
	}

	// By the rules of the market, not by what the contract answers.
	const fee = (PRICE * assetScore(8_000, true)) / SCORE_SCALE;
	const compensation = (PRICE * -assetScore(2_000, true)) / SCORE_SCALE;
	const expected = [
		{ who: good, kind: "payout", entryId: goodEntry, amount: COLLATERAL + fee },
		{ who: buyer, kind: "refund", entryId: goodEntry, amount: PRICE - fee },
		{
			who: bad,
			kind: "payout",
			entryId: badEntry,
			amount: COLLATERAL - compensation,
		},
		{
			who: smartBuyer,
			kind: "refund",
			entryId: badEntry,
			amount: PRICE + compensation,
		},
	];
	for (const { who, kind, entryId, amount } of expected) {
		expect(await claimsOf(who)).toMatchObject([
			{ kind, ready: true, claimed: false, amount: String(amount) },
		]);
		if (kind === "payout") await send("market", "claimPayoutFor", [entryId]);
		else await send("market", "claimRefundFor", [entryId, who.address]);
		expect(await balanceOf(who.address)).toBe(amount);
		// The worker reads the event, and then the site knows the transaction too.
		await vi.waitFor(
			async () =>
				expect(await claimsOf(who)).toMatchObject([
					{
						claimed: true,
						amount: String(amount),
						txHash: expect.stringMatching(/^0x[0-9a-f]{64}$/),
					},
				]),
			{ timeout: 10_000, interval: 200 },
		);
	}
	expect(await balanceOf(market)).toBe(0n);

	// Only the texts of errors are printed on a failure: the whole log could have what must stay secret.
	const log = local.log();
	const errors = log
		.split("\n")
		.filter((line) => line.includes('"level":"error"'))
		.map((line) => {
			const { message, problem, code } = JSON.parse(line);
			return { message, problem, code };
		});
	expect(errors).toEqual([]);
	for (const { envelope } of delivered)
		expect(log.includes(envelope.salt.slice(2))).toBe(false);
});
