import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import { askChain, type ChainClient } from "#/platform/chain/client";
import type { LoadClaimable } from "../ports/claim-store";

/** `PurchaseStatus` of the contract when the buyer already has the refund. */
const REFUNDED = 2;

/**
 * Asks for all claims in one request: a long list does not use up the limits of the node, and all answers are from the
 * same block.
 */
export function createClaimableReader(
	client: Pick<ChainClient, "multicall">,
	findMarket: (chainId: number, market: string) => Deployment | undefined,
): LoadClaimable {
	return (claims, account) =>
		askChain(async () => {
			const targets = claims.map(({ kind, chainId, market, entryId }) => {
				const deployment = findMarket(chainId, market);
				if (!deployment) throw new Error(`Unknown market ${market}`);
				return {
					kind,
					entryId: BigInt(entryId),
					contract: {
						address: market,
						abi: youKnowMarketAbis[deployment.abi],
					},
				};
			});
			const results = await client.multicall({
				allowFailure: false,
				// Without it viem splits a long list into several requests.
				batchSize: 0,
				contracts: [
					...targets.map(({ kind, entryId, contract }) =>
						kind === "refund"
							? ({
									...contract,
									functionName: "claimableRefund",
									args: [entryId, account],
								} as const)
							: ({
									...contract,
									functionName: "claimablePayout",
									args: [entryId],
								} as const),
					),
					// "Not ready" does not say whether the money was already paid.
					...targets.map(({ kind, entryId, contract }) =>
						kind === "refund"
							? ({
									...contract,
									functionName: "purchaseOf",
									args: [entryId, account],
								} as const)
							: ({
									...contract,
									functionName: "getEntry",
									args: [entryId],
								} as const),
					),
				],
			});
			return targets.map((_, index) => {
				const claimable = results[index];
				const paid = results[targets.length + index];
				if (!Array.isArray(claimable) || paid === undefined)
					throw new Error("The node answered with something else");
				const [ready, amount] = claimable as readonly [boolean, bigint];
				return {
					ready,
					amount,
					isPaid:
						typeof paid === "object" && "payoutClaimed" in paid
							? paid.payoutClaimed
							: paid === REFUNDED,
				};
			});
		});
}
