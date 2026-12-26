import type { Hex } from "viem";

/**
 * The text a buyer signs with `personal_sign` to get a forecast. The agents' wallets allow only texts that begin with
 * its first line, so any change here also needs a change of their rules.
 */
export function openForecastMessage(request: {
	chainId: number;
	market: Hex;
	entryId: bigint;
	buyer: Hex;
	/** Seconds since 1970. */
	expiresAt: number;
}): string {
	return [
		"youknow open",
		`chainId: ${request.chainId}`,
		`market: ${request.market.toLowerCase()}`,
		`entryId: ${request.entryId}`,
		`buyer: ${request.buyer.toLowerCase()}`,
		`expiresAt: ${request.expiresAt}`,
	].join("\n");
}
