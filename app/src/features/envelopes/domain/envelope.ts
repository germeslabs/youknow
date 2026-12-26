import type { Envelope } from "@youknow/shared";

/** No signature is asked for, so without a limit anybody could fill the database. */
export const MAX_ENVELOPES_PER_ROUND = 1000;

export type StoredEnvelope = Envelope & { commitHash: `0x${string}` };

/** A signed request of a buyer for the forecast they paid for. */
export type OpenRequest = {
	chainId: number;
	market: `0x${string}`;
	entryId: bigint;
	buyer: `0x${string}`;
	/** Seconds since 1970. */
	expiresAt: number;
	signature: `0x${string}`;
};

export type PurchaseRequest = Pick<
	OpenRequest,
	"chainId" | "market" | "entryId" | "buyer"
>;

/** What the contract says about an entry and one buyer at the moment of the request. */
export type PurchaseFacts = {
	roundId: bigint;
	seller: `0x${string}`;
	commitHash: `0x${string}`;
	hasBought: boolean;
	/** Feed ids of the round, in the order of the probabilities. */
	assets: readonly `0x${string}`[];
	start: bigint;
	/** Time of the latest block, in seconds since 1970. */
	now: bigint;
};

/** What the contract says about a round at the moment of the submission. */
export type RoundFacts = {
	start: bigint;
	/** Time of the latest block, in seconds since 1970. */
	now: bigint;
	/** Feed ids, in the order of the probabilities. */
	assets: readonly `0x${string}`[];
};
