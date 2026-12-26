import type { Position } from "./round";

type Hex = `0x${string}`;

/** Money of one participant: a buyer's refund for a copy, or a seller's payout for an entry. */
export type ClaimRecord = {
	kind: "refund" | "payout";
	chainId: number;
	market: Hex;
	roundId: string;
	entryId: string;
	position: Position;
	/** Set once the money was paid. */
	claimed: { amount: string; txHash: Hex } | null;
};

export type Claim = Omit<ClaimRecord, "position" | "claimed"> & {
	/** Whether the money can be claimed now. */
	ready: boolean;
	/** USDC base units. Null until the contract knows the amount. */
	amount: string | null;
	/** The money was paid. For the first seconds only the contract says so: then `amount` and `txHash` are still null. */
	claimed: boolean;
	/** The transaction that paid. */
	txHash: Hex | null;
};
