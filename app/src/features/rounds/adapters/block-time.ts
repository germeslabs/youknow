import type { IClock } from "#/core/ports/clock";
import { askChain, type ChainClient } from "#/platform/chain/client";

const KEEP_MS = 2_000;

/**
 * Time of the latest block, in seconds since 1970. Kept for two seconds: everybody may read rounds, and the public node
 * must not get a request for each of them. A failure is not kept.
 */
export function createBlockTime(
	client: Pick<ChainClient, "getBlock">,
	clock: IClock,
): () => Promise<bigint> {
	let known: { askedAt: number; time: Promise<bigint> } | undefined;
	return () => {
		const askedAt = clock.now().getTime();
		if (known && askedAt - known.askedAt < KEEP_MS) return known.time;
		const time = askChain(async () => (await client.getBlock()).timestamp);
		const asked = { askedAt, time };
		known = asked;
		time.catch(() => {
			if (known === asked) known = undefined;
		});
		return time;
	};
}
