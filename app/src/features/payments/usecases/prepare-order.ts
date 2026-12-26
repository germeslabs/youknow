import { COMMIT_NONCE_TAG, commitNonce } from "@youknow/shared";
import { notFound } from "#/core/errors/app-error";
import { acceptedUntil, type CommitOrder, type Order } from "../domain/order";
import type { Payment } from "../domain/payment";
import {
	type PreparedOrder,
	type TypedData,
	toTypedData,
} from "../domain/prepared-order";
import type { OrderStore } from "../ports/order-store";
import { type AcceptPaymentDeps, acceptPayment } from "./accept-payment";
import { checkOrderIsPossible, checkWallet, loadOrder } from "./quote-order";

type Hex = `0x${string}`;

export type PrepareOrderDeps = AcceptPaymentDeps & {
	orders: OrderStore;
	generateNonce: () => Hex;
};

/**
 * Keeps an order until its wallet signs it. An agent then returns only the id and the signature, so it cannot spoil a
 * long field on the way. Refuses at once when a payment would be refused anyway.
 */
export async function prepareOrder(
	deps: PrepareOrderDeps,
	order: Order,
	wallet: Hex,
): Promise<PreparedOrder & { typedData: TypedData; acceptedUntil: bigint }> {
	const loaded = await loadOrder(deps, order);
	await checkOrderIsPossible(deps, loaded, wallet);
	const { quote } = loaded;
	const prepared: PreparedOrder = {
		orderId: deps.generateId("order"),
		order,
		roundId: quote.roundId,
		forecast: quote.forecast,
		price: quote.price,
		authorization: {
			from: wallet,
			to: quote.payTo,
			value: quote.amount,
			validAfter: 0n,
			validBefore: quote.validUntil,
			// The contract takes no other nonce for this entry.
			nonce:
				order.kind === "commit"
					? commitNonce(order)
					: purchaseNonce(deps.generateNonce),
		},
	};
	await checkWallet(deps, loaded, prepared.authorization);
	await deps.orders.add(prepared, deps.clock.now());
	return {
		...prepared,
		typedData: toTypedData(prepared, quote.usdc),
		acceptedUntil: acceptedUntil(
			order.kind,
			loaded.round.start,
			quote.validUntil,
		),
	};
}

/**
 * Throws when a seller could not pay for an entry now: too late, payments paused, a wrong price or too little USDC. Ask
 * before the forecast is stored, because every stored one takes a place in its round.
 */
export async function checkSale(
	deps: PrepareOrderDeps,
	order: Omit<CommitOrder, "kind" | "commitHash">,
	wallet: Hex,
): Promise<void> {
	// There is no forecast yet, and nothing here depends on its hash.
	const loaded = await loadOrder(deps, {
		...order,
		kind: "commit",
		commitHash: `0x${"0".repeat(64)}`,
	});
	const withoutForecast = { ...deps, hasEnvelope: async () => true };
	await checkOrderIsPossible(withoutForecast, loaded, wallet);
	await checkWallet(deps, loaded, {
		from: wallet,
		nonce: deps.generateNonce(),
	});
}

/** A nonce with the tag belongs to an entry, and the contract refuses it for a purchase. */
function purchaseNonce(generateNonce: () => Hex): Hex {
	const nonce = generateNonce();
	return nonce.startsWith(COMMIT_NONCE_TAG)
		? purchaseNonce(generateNonce)
		: nonce;
}

/**
 * Turns a signed order into a payment. The nonce was fixed when the order was prepared, so a repeat returns the same
 * payment, also after the order has expired.
 */
export async function submitOrder(
	deps: PrepareOrderDeps,
	orderId: string,
	signature: Hex,
): Promise<Payment> {
	const prepared = await deps.orders.get(orderId);
	if (!prepared)
		throw notFound(
			"There is no such order. Prepare it again",
			"payments.unknown_order",
		);
	return acceptPayment(
		deps,
		prepared.order,
		{ ...prepared.authorization, signature },
		prepared.forecast,
	);
}
