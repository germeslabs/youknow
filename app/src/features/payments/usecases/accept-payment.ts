import { conflict, paymentRequired } from "#/core/errors/app-error";
import type { IClock } from "#/core/ports/clock";
import type { GenerateIdFn } from "#/core/ports/id-generator";
import type { Authorization, Order, Quote } from "../domain/order";
import { type Payment, type StoredPayment, toPayment } from "../domain/payment";
import type { PaymentStore } from "../ports/payment-store";
import {
	checkOrderIsPossible,
	type LoadedOrder,
	loadOrder,
	type QuoteDeps,
} from "./quote-order";

export type AcceptPaymentDeps = QuoteDeps & {
	store: PaymentStore;
	generateId: GenerateIdFn;
	clock: IClock;
};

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
	const loaded = await loadOrder(deps, order);
	const { deployment, quote } = loaded;
	const { from, nonce } = authorization;

	if (authorization.to !== quote.payTo || authorization.value !== quote.amount)
		throw paymentRequired(
			"The payment is for another market or amount",
			"payments.wrong_payment",
		);
	// Before anything is said about earlier payments: otherwise a stranger could ask in the name of a participant.
	if (!(await reader.isSignedBy(deployment, authorization)))
		throw paymentRequired(
			"The signature is not valid",
			"payments.bad_signature",
		);

	const existing =
		(await store.findByNonce(order.chainId, from, nonce)) ??
		(await store.findActive(quote, from));
	if (existing) return answerWith(existing, quote, authorization);
	const made = await findMadeOrder(deps, loaded, from);
	if (made) return made;

	await checkOrderIsPossible(deps, loaded, from);
	checkTimes(authorization, loaded);
	const wallet = await reader.loadWallet(deployment, authorization);
	if (wallet.isNonceUsed)
		throw paymentRequired(
			"This payment was already used or cancelled",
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
	return answerWith(payment, quote, authorization);
}

function answerWith(
	stored: StoredPayment,
	quote: Quote,
	{ nonce }: Authorization,
): Payment {
	if (isForOrder(stored, quote)) return toPayment(stored);
	if (stored.nonce === nonce)
		throw conflict(
			"This signature was already used for another order",
			"payments.signature_used",
		);
	throw conflict(
		"You already have another forecast in this round. It cannot be changed",
		stored.state === "done"
			? "payments.already_committed"
			: "payments.order_in_progress",
	);
}

function isForOrder(stored: StoredPayment, { order, roundId }: Quote): boolean {
	if (
		stored.kind !== order.kind ||
		stored.chainId !== order.chainId ||
		stored.market !== order.market ||
		stored.roundId !== String(roundId)
	)
		return false;
	return order.kind === "buy"
		? stored.entryId === String(order.entryId)
		: stored.commitHash === order.commitHash &&
				stored.price === String(order.price) &&
				stored.collateral === String(order.collateral);
}

/** The participant may have made the same entry or purchase directly, without this server. */
async function findMadeOrder(
	{ reader }: AcceptPaymentDeps,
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
	if (order.kind === "buy")
		return (await reader.hasBought(deployment, order.entryId, from))
			? done(order.entryId)
			: undefined;
	const entry = await reader.loadEntryOf(deployment, order.roundId, from);
	if (!entry) return undefined;
	if (entry.commitHash === order.commitHash) return done(entry.entryId);
	throw conflict(
		"You already have another forecast in this round. It cannot be changed",
		"payments.already_committed",
	);
}

function checkTimes(
	{ validAfter, validBefore }: Authorization,
	{ round }: LoadedOrder,
): void {
	if (validBefore <= round.now)
		throw paymentRequired("The signature has expired", "payments.expired");
	if (validAfter >= round.now)
		throw paymentRequired(
			"The signature is not valid yet",
			"payments.not_valid_yet",
		);
	if (validBefore > round.start)
		throw paymentRequired(
			"The signature must end before the round starts",
			"payments.valid_too_long",
		);
}
