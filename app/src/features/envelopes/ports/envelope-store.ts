import type { Envelope } from "@youknow/shared";
import type { StoredEnvelope } from "../domain/envelope";

export type EnvelopeStore = {
	/** Synchronous with save so a concurrent request cannot take the last place between checking and counting. */
	has: (
		envelope: Pick<StoredEnvelope, "chainId" | "market" | "commitHash">,
	) => boolean;
	/**
	 * Whether the forecast behind an entry is stored: hash, round and seller must all match, because the contract accepts
	 * a copied hash. Without a seller only the hash and the round are compared.
	 */
	hasForEntry: (entry: {
		chainId: number;
		market: `0x${string}`;
		commitHash: `0x${string}`;
		roundId: bigint;
		seller?: `0x${string}`;
	}) => Promise<boolean>;
	/** The forecast behind an entry, matched by hash, round and seller. */
	loadForEntry: (entry: {
		chainId: number;
		market: `0x${string}`;
		commitHash: `0x${string}`;
		roundId: bigint;
		seller: `0x${string}`;
	}) => Promise<Envelope | undefined>;
	/**
	 * Returns false and saves nothing when the round already has `limit` envelopes. Saving the same one again is not an
	 * error and changes nothing.
	 */
	save: (
		envelope: StoredEnvelope,
		options: { createdAt: Date; limit: number },
	) => boolean;
};
