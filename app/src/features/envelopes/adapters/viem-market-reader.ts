import {
	type Deployment,
	EntryStatus,
	RoundStatus,
	youKnowMarketAbis,
} from "@youknow/shared";
import {
	askChain,
	type ChainClient,
	nodeIsBehind,
} from "#/platform/chain/client";
import type { MarketReader } from "../ports/market-reader";

export function createViemMarketReader(client: ChainClient): MarketReader {
	const contract = ({ market, abi }: Deployment) => ({
		address: market,
		abi: youKnowMarketAbis[abi],
	});
	return {
		loadRound: (deployment, roundId) =>
			askChain(async () => {
				const [round, block] = await Promise.all([
					client.readContract({
						...contract(deployment),
						functionName: "getRound",
						args: [roundId],
					}),
					client.getBlock(),
				]);
				if (round.status === RoundStatus.None) return undefined;
				return {
					start: round.start,
					now: block.timestamp,
					assetCount: round.assets.length,
				};
			}),
		loadCommitHash: (deployment, roundId, seller) =>
			askChain(async () => {
				const entryId = await client.readContract({
					...contract(deployment),
					functionName: "entryIdOf",
					args: [roundId, seller],
				});
				if (entryId === 0n) return undefined;
				const entry = await client.readContract({
					...contract(deployment),
					functionName: "getEntry",
					args: [entryId],
				});
				// The two reads can reach different servers, and one of them can be behind.
				if (
					entry.status === EntryStatus.None ||
					entry.roundId !== roundId ||
					entry.seller.toLowerCase() !== seller.toLowerCase()
				)
					throw nodeIsBehind();
				return entry.commitHash;
			}),
	};
}
