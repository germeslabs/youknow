import type { Deployment, Deployments } from "./deployments";

/** Undefined for a market we do not know. Never read or trust a contract that is not in the list. */
export function findDeployment(
	{ all }: Deployments,
	chainId: number,
	market: string,
): Deployment | undefined {
	return all.find((item) => item.chainId === chainId && item.market === market.toLowerCase());
}
