import type { Authorization, Quote } from "../domain/order";
import type { StoredPayment } from "../domain/payment";

type Hex = `0x${string}`;

export type PaymentStore = {
	get: (paymentId: string) => Promise<StoredPayment | undefined>;
	findByNonce: (
		chainId: number,
		from: Hex,
		nonce: Hex,
	) => Promise<StoredPayment | undefined>;
	/** The payment of this participant for the same round (entry) or the same entry (purchase) that has not failed. */
	findActive: (quote: Quote, from: Hex) => Promise<StoredPayment | undefined>;
	/**
	 * Adds a `queued` payment, or adds nothing and returns the one that `findByNonce` or `findActive` finds. Looking and
	 * adding are one step, so two requests at once cannot store two payments for one order.
	 */
	add: (
		payment: {
			paymentId: string;
			quote: Quote;
			authorization: Authorization;
		},
		createdAt: Date,
	) => Promise<{ added: boolean; payment: StoredPayment }>;
};
