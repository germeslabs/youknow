import type { RoundFacts, StoredEnvelope } from "./envelope";

export const MAX_UNUSED = 100;

type Hex = `0x${string}`;
type Pending = {
	/** Commit hash to seller. One seller can prepare many different forecasts. */
	sellers: Map<Hex, Hex>;
	check?: { now: bigint; done?: Promise<void> };
};
type Round = {
	chainId: number;
	start: bigint;
	networks: Map<string, Pending>;
};

async function releaseCommitted(
	pending: Pending,
	load: (account: Hex) => Promise<Hex | undefined>,
) {
	const sellers = [...new Set(pending.sellers.values())];
	const hashes = await Promise.all(sellers.map(load));
	for (const [index, hash] of hashes.entries()) {
		if (hash && pending.sellers.get(hash) === sellers[index])
			pending.sellers.delete(hash);
	}
}

/** Only successful inserts use memory, at most the round limit per open round. */
export function createPendingEnvelopes() {
	const rounds = new Map<string, Round>();
	return (
		{ chainId, market, roundId, commitHash, seller }: StoredEnvelope,
		{ start, now }: RoundFacts,
		network: string,
	) => {
		for (const [key, round] of rounds) {
			if (round.chainId === chainId && round.start <= now) rounds.delete(key);
		}
		const key = `${chainId}/${market}/${roundId}`;
		const current = () => rounds.get(key)?.networks.get(network);
		return {
			full: () => (current()?.sellers.size ?? 0) >= MAX_UNUSED,
			count: () => {
				const round = rounds.get(key) ?? {
					chainId,
					start,
					networks: new Map<string, Pending>(),
				};
				const pending = round.networks.get(network) ?? {
					sellers: new Map<Hex, Hex>(),
				};
				pending.sellers.set(commitHash, seller);
				round.networks.set(network, pending);
				rounds.set(key, round);
			},
			/** At the limit only. Share one check per seller and block time, including concurrent requests. */
			refresh: async (load: (account: Hex) => Promise<Hex | undefined>) => {
				const pending = current();
				if (!pending || pending.sellers.size < MAX_UNUSED) return;
				if (pending.check?.now === now) return pending.check.done;
				const done = releaseCommitted(pending, load);
				pending.check = { now, done };
				try {
					await done;
					if (pending.check?.done === done) pending.check = { now };
				} catch (error) {
					if (pending.check?.done === done) delete pending.check;
					throw error;
				}
			},
		};
	};
}
