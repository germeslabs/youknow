import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import { encodeFunctionData } from "viem";
import type { ClaimCall, ClaimData } from "../domain/claim";

/** The call that pays the participant, whoever sends it: their own wallet may have no ETH for gas. */
export function toClaimCall(
	{ abi, chainId, market }: Deployment,
	{ kind, entryId }: Pick<ClaimData, "kind" | "entryId">,
	account: `0x${string}`,
): ClaimCall {
	const contract = { abi: youKnowMarketAbis[abi] };
	const data =
		kind === "refund"
			? encodeFunctionData({
					...contract,
					functionName: "claimRefundFor",
					args: [BigInt(entryId), account],
				})
			: encodeFunctionData({
					...contract,
					functionName: "claimPayoutFor",
					args: [BigInt(entryId)],
				});
	return { chainId, to: market, data, value: "0" };
}
