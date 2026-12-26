import type { StoredEnvelope } from "../domain/envelope";

export type EnvelopeStore = {
	has: (
		envelope: Pick<StoredEnvelope, "chainId" | "market" | "commitHash">,
	) => Promise<boolean>;
	/**
	 * Returns false and saves nothing when the round already has `limit` envelopes. Saving the same one again is not an
	 * error and changes nothing.
	 */
	save: (
		envelope: StoredEnvelope,
		options: { createdAt: Date; limit: number },
	) => Promise<boolean>;
};
