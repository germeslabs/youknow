import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import { askChain, type ChainClient } from "#/platform/chain/client";
import type { LoadClaimable } from "../ports/claim-store";

/** Asks for all claims in one request, so that a long list does not use up the limits of the node. */
export function createClaimableReader(
	client: Pick<ChainClient, "multicall">,
	findMarket: (chainId: number, market: string) => Deployment | undefined,
): LoadClaimable {
	return (claims, account) =>
		askChain(async () => {
			const results = await client.multicall({
				allowFailure: false,
				contracts: claims.map(({ kind, chainId, market, entryId }) => {
					const deployment = findMarket(chainId, market);
					if (!deployment) throw new Error(`Unknown market ${market}`);
					const contract = {
						address: market,
						abi: youKnowMarketAbis[deployment.abi],
					};
					return kind === "refund"
						? ({
								...contract,
								functionName: "claimableRefund",
								args: [BigInt(entryId), account],
							} as const)
						: ({
								...contract,
								functionName: "claimablePayout",
								args: [BigInt(entryId)],
							} as const);
				}),
			});
			return results.map(([ready, amount]) => ({ ready, amount }));
		});
}
