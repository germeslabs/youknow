import {
	type Deployment,
	EntryStatus,
	openForecastMessage,
	RoundStatus,
	youKnowMarketAbis,
} from "@youknow/shared";
import { hashMessage, verifyMessage } from "viem";
import {
	askChain,
	type ChainClient,
	nodeIsBehind,
} from "#/platform/chain/client";
import { isAcceptedByWallet } from "#/platform/chain/smart-wallet";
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
		loadPurchase: (deployment, entryId, buyer) =>
			askChain(async () => {
				const entry = await client.readContract({
					...contract(deployment),
					functionName: "getEntry",
					args: [entryId],
				});
				if (entry.status === EntryStatus.None) return undefined;
				const [round, purchase, block] = await Promise.all([
					client.readContract({
						...contract(deployment),
						functionName: "getRound",
						args: [entry.roundId],
					}),
					client.readContract({
						...contract(deployment),
						functionName: "purchaseOf",
						args: [entryId, buyer],
					}),
					client.getBlock(),
				]);
				// Without this the start would be 0, and the forecast would open before the round.
				if (round.status === RoundStatus.None) throw nodeIsBehind();
				return {
					roundId: entry.roundId,
					seller: entry.seller.toLowerCase() as `0x${string}`,
					commitHash: entry.commitHash,
					// Bought, or bought and refunded: both have paid.
					hasBought: purchase !== 0,
					assets: round.assets,
					start: round.start,
					now: block.timestamp,
				};
			}),
		isSignedByBuyer: async (request) => {
			const { buyer, signature } = request;
			const message = openForecastMessage(request);
			const signed = { address: buyer, message, signature };
			// An ordinary wallet needs no request to the node. The function throws for a signature it cannot read.
			if (await verifyMessage(signed).catch(() => false)) return true;
			return askChain(async () => {
				const code = await client.getCode({ address: buyer });
				return code
					? isAcceptedByWallet(client, buyer, hashMessage(message), signature)
					: false;
			});
		},
	};
}
