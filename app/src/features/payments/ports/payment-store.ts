import type { Authorization, Quote } from "../domain/order";
import type { StoredPayment } from "../domain/payment";

type Hex = `0x${string}`;

export type PaymentStore = {
	get: (paymentId: string) => Promise<StoredPayment | undefined>;
	/**
	 * The payment made with this signature. A seller signs the same nonce for the same entry every time, and a buyer may
	 * repeat one, so another signature with it finds the payment that has not failed, and nothing when all have. The exact
	 * signature of a buyer always finds its own payment, that of a seller the one that has not failed.
	 */
	findRepeat: (
		chainId: number,
		authorization: Authorization,
	) => Promise<StoredPayment | undefined>;
	/** The payment of this participant for the same round (entry) or the same entry (purchase) that has not failed. */
	findActive: (quote: Quote, from: Hex) => Promise<StoredPayment | undefined>;
	/**
	 * Adds a `queued` payment, or adds nothing and returns the one that `findRepeat` or `findActive` finds. Looking and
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
