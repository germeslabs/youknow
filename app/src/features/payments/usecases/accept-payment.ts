import { conflict, paymentRequired } from "#/core/errors/app-error";
import type { IClock } from "#/core/ports/clock";
import type { GenerateIdFn } from "#/core/ports/id-generator";
import {
	type Authorization,
	hasValidNonce,
	isSameForecast,
	type Order,
	type Quote,
} from "../domain/order";
import { type Payment, type StoredPayment, toPayment } from "../domain/payment";
import type { PaymentStore } from "../ports/payment-store";
import {
	checkOrderIsPossible,
	type LoadedOrder,
	loadOrder,
	type QuoteDeps,
	servedMarket,
} from "./quote-order";

export type AcceptPaymentDeps = QuoteDeps & {
	store: PaymentStore;
	generateId: GenerateIdFn;
	clock: IClock;
};

/** The database keeps no larger number. */
const MAX_STORED_TIME = 2n ** 63n - 1n;

/**
 * Checks a signed payment and puts it in the queue of the worker. A repeat never takes money twice: the same signature
 * returns its payment, and a new signature for an order that is done or on its way returns the existing one. No message
 * here may contain the signature.
 */
export async function acceptPayment(
	deps: AcceptPaymentDeps,
	order: Order,
	authorization: Authorization,
): Promise<Payment> {
	const { reader, store, generateId, clock } = deps;
	const deployment = servedMarket(deps, order);
	const { from, nonce, validAfter, validBefore } = authorization;
	const wrongPayment = () =>
		paymentRequired(
			"The payment is for another market or amount",
			"payments.wrong_payment",
		);

	if (authorization.to !== deployment.market) throw wrongPayment();
	if (!hasValidNonce(order, authorization))
		throw paymentRequired(
			order.kind === "commit"
				? "The nonce is not for this entry. Sign commitNonceOf(roundId, commitHash, price, collateral) of the market as the nonce"
				: "The nonce looks like one of an entry. Sign again with a random one",
			"payments.wrong_nonce",
		);
	if (validBefore > MAX_STORED_TIME) throw validTooLong();
	if (validAfter > MAX_STORED_TIME) throw notValidYet();
	// Before anything is said about earlier payments: otherwise a stranger could ask in the name of a participant.
	if (!(await reader.isSignedBy(deployment, authorization)))
		throw paymentRequired(
			"The signature is not valid",
			"payments.bad_signature",
		);
	// Before the contract is asked: a participant gets their payment whatever has happened to the entry since.
	const repeated = await store.findRepeat(order.chainId, authorization);
	if (repeated) return answerToRepeat(repeated, order);

	const loaded = await loadOrder(deps, order);
	const { quote } = loaded;
	if (authorization.value !== quote.amount) throw wrongPayment();
	const active = await store.findActive(quote, from);
	if (active) return answerToSecond(active, quote);
	const made = await findMadeOrder(deps, loaded, from);
	if (made) return made;

	await checkOrderIsPossible(deps, loaded, from);
	checkTimes(authorization, loaded);
	const wallet = await reader.loadWallet(deployment, authorization);
	if (wallet.isNonceUsed)
		throw paymentRequired(
			order.kind === "commit"
				? "This payment was already used or cancelled. Commit the forecast again with a new salt"
				: "This payment was already used or cancelled",
			"payments.used",
		);
	if (wallet.balance < quote.amount)
		throw paymentRequired(
			"The wallet has too little USDC",
			"payments.too_little_usdc",
		);

	const paymentId = generateId("pay");
	const { payment } = await store.add(
		{ paymentId, quote, authorization },
		clock.now(),
	);
	return payment.nonce === nonce
		? answerToRepeat(payment, order)
		: answerToSecond(payment, quote);
}

/** The same signature again. */
function answerToRepeat(stored: StoredPayment, order: Order): Payment {
	if (isForOrder(stored, order)) return toPayment(stored);
	throw conflict(
		"This signature was already used for another order",
		"payments.signature_used",
	);
}

/** Another signature of a participant who already has a payment for this round or entry. */
function answerToSecond(
	stored: StoredPayment,
	{ order, forecast }: Quote,
): Payment {
	if (order.kind === "buy") {
		const paidFor = stored.seller && {
			roundId: BigInt(stored.roundId),
			seller: stored.seller,
			commitHash: stored.commitHash,
		};
		if (paidFor && isSameForecast(paidFor, forecast)) return toPayment(stored);
		throw conflict(
			"You have a payment for this entry from before its forecast changed. Wait until that payment ends",
			"payments.order_in_progress",
		);
	}
	if (isForOrder(stored, order)) return toPayment(stored);
	throw conflict(
		"You already have another forecast in this round. It cannot be changed",
		stored.state === "done"
			? "payments.already_committed"
			: "payments.order_in_progress",
	);
}

function isForOrder(stored: StoredPayment, order: Order): boolean {
	if (
		stored.kind !== order.kind ||
		stored.chainId !== order.chainId ||
		stored.market !== order.market
	)
		return false;
	return order.kind === "buy"
		? stored.entryId === String(order.entryId)
		: stored.roundId === String(order.roundId) &&
				stored.commitHash === order.commitHash &&
				stored.price === String(order.price) &&
				stored.collateral === String(order.collateral);
}

/** The participant may have made the same entry or purchase directly, without this server. */
async function findMadeOrder(
	{ reader, checkNodeKnows }: AcceptPaymentDeps,
	{ deployment, quote }: LoadedOrder,
	from: `0x${string}`,
): Promise<Payment | undefined> {
	const { order } = quote;
	const done = (entryId: bigint): Payment => ({
		paymentId: null,
		kind: order.kind,
		state: "done",
		entryId: String(entryId),
		txHash: null,
		reason: null,
	});
	const { chainId, market } = order;
	if (order.kind === "buy") {
		const { entryId } = order;
		if (await reader.hasBought(deployment, entryId, from)) return done(entryId);
		await checkNodeKnows({
			chainId,
			market,
			name: "ForecastBought",
			entryId,
			account: from,
		});
		return undefined;
	}
	const { roundId } = order;
	const entry = await reader.loadEntryOf(deployment, roundId, from);
	if (!entry) {
		await checkNodeKnows({
			chainId,
			market,
			name: "ForecastCommitted",
			roundId,
			account: from,
		});
		return undefined;
	}
	if (
		entry.commitHash === order.commitHash &&
		entry.price === order.price &&
		entry.collateral === order.collateral
	)
		return done(entry.entryId);
	throw conflict(
		"You already committed a different forecast, price or collateral for this round",
		"payments.already_committed",
	);
}

function checkTimes(
	{ validAfter, validBefore }: Authorization,
	{ round }: LoadedOrder,
): void {
	if (validBefore <= round.now)
		throw paymentRequired("The signature has expired", "payments.expired");
	if (validAfter >= round.now) throw notValidYet();
	if (validBefore > round.start) throw validTooLong();
}

function notValidYet() {
	return paymentRequired(
		"The signature is not valid yet",
		"payments.not_valid_yet",
	);
}

function validTooLong() {
	return paymentRequired(
		"The signature must end before the round starts",
		"payments.valid_too_long",
	);
}
