import type { Envelope } from "@youknow/shared";

/** No signature is asked for, so without a limit anybody could fill the database. */
export const MAX_ENVELOPES_PER_ROUND = 1000;

export type StoredEnvelope = Envelope & { commitHash: `0x${string}` };

/** What the contract says about a round at the moment of the submission. */
export type RoundFacts = {
	start: bigint;
	/** Time of the latest block, in seconds since 1970. */
	now: bigint;
	assetCount: number;
};
