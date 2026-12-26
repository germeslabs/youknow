import type { Deployment } from "@youknow/shared";
import { notFound } from "#/core/errors/app-error";
import type { PurchaseFacts, PurchaseRequest } from "../domain/envelope";
import type { MarketReader } from "../ports/market-reader";

type Deps = {
	findMarket: (chainId: number, market: string) => Deployment | undefined;
	reader: Pick<MarketReader, "loadPurchase">;
};

/** What anybody can read in the contract about an entry and one buyer. It has nothing of the forecast itself. */
export async function describePurchase(
	{ findMarket, reader }: Deps,
	{ chainId, market, entryId, buyer }: PurchaseRequest,
): Promise<PurchaseFacts> {
	const deployment = findMarket(chainId, market);
	if (!deployment)
		throw notFound("We do not serve this market", "envelopes.unknown_market");
	const purchase = await reader.loadPurchase(deployment, entryId, buyer);
	if (!purchase)
		throw notFound("The market has no such entry", "envelopes.unknown_entry");
	return purchase;
}
