import { formatReference } from "./market";

type Hex = `0x${string}`;

export type ClaimData = {
	kind: "refund" | "payout";
	chainId: number;
	market: Hex;
	entryId: string;
	/** Whether the money can be claimed now. */
	ready: boolean;
	/** USDC base units. Null until the contract knows the amount. */
	amount: string | null;
	/** The money was paid. In the first seconds the amount and the transaction are still null. */
	claimed: boolean;
	txHash: Hex | null;
};

/** A transaction that anybody can send for the participant, if the worker does not. */
export type ClaimCall = { chainId: number; to: Hex; data: Hex; value: "0" };

export function describeClaim(claim: ClaimData, call: ClaimCall | undefined) {
	const { kind, amount, txHash } = claim;
	return {
		kind,
		entry: formatReference({ ...claim, id: BigInt(claim.entryId) }),
		state: claim.claimed
			? ("paid" as const)
			: claim.ready
				? ("ready" as const)
				: ("waiting" as const),
		amount,
		txHash,
		// Whoever sends a claim of zero pays gas for nothing.
		...(call && amount !== "0" && { transaction: call }),
	};
}

/** The money of one state. An unknown amount is not counted as zero: it is only in the items. */
export function sumOf(claims: readonly ClaimData[], claimed: boolean): bigint {
	return claims
		.filter((claim) => claim.claimed === claimed && claim.amount !== null)
		.reduce((sum, { amount }) => sum + BigInt(amount ?? 0), 0n);
}
