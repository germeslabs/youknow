import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import { encodeFunctionData } from "viem";
import type { ClaimCall, ClaimData } from "../domain/claim";

/** The call that pays the participant who sends it. Nobody else can take the money with it. */
export function toClaimCall(
	{ abi, chainId, market }: Deployment,
	{ kind, entryId }: Pick<ClaimData, "kind" | "entryId">,
): ClaimCall {
	const data = encodeFunctionData({
		abi: youKnowMarketAbis[abi],
		functionName: kind === "refund" ? "claimRefund" : "claimPayout",
		args: [BigInt(entryId)],
	});
	return { chainId, to: market, data, value: "0" };
}
