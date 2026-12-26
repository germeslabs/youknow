type Hex = `0x${string}`;

export type PaymentState = "queued" | "sent" | "done" | "failed";

/** What anybody who knows the id may see. It must never contain the signature. */
export type Payment = {
	/** Null when the entry or the purchase was made without a payment through this server. */
	paymentId: string | null;
	kind: "commit" | "buy";
	state: PaymentState;
	entryId: string | null;
	txHash: string | null;
	/** Why it failed. */
	reason: string | null;
};

/** A payment as it is stored, without the signature. */
export type StoredPayment = Payment & {
	paymentId: string;
	chainId: number;
	market: Hex;
	roundId: string;
	commitHash: Hex;
	/** The seller of the bought entry. Null for a commit. */
	seller: Hex | null;
	price: string;
	collateral: string | null;
	from: Hex;
	nonce: Hex;
};

export function toPayment(stored: StoredPayment): Payment {
	const { paymentId, kind, state, entryId, txHash, reason } = stored;
	return { paymentId, kind, state, entryId, txHash, reason };
}
