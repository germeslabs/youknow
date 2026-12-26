import type { Deployment } from "@youknow/shared";
import { notFound } from "#/core/errors/app-error";
import type { CheckNodeKnows } from "#/core/ports/node-check";
import type { PurchaseFacts, PurchaseRequest } from "../domain/envelope";
import type { MarketReader } from "../ports/market-reader";

type Deps = {
	findMarket: (chainId: number, market: string) => Deployment | undefined;
	reader: Pick<MarketReader, "loadPurchase">;
	checkNodeKnows: CheckNodeKnows;
};

/** What anybody can read in the contract about an entry and one buyer. It has nothing of the forecast itself. */
export async function describePurchase(
	{ findMarket, reader, checkNodeKnows }: Deps,
	{ chainId, market, entryId, buyer }: PurchaseRequest,
): Promise<PurchaseFacts> {
	const deployment = findMarket(chainId, market);
	if (!deployment)
		throw notFound("We do not serve this market", "envelopes.unknown_market");
	const purchase = await reader.loadPurchase(deployment, entryId, buyer);
	const place = { chainId, market, entryId };
	if (!purchase) {
		await checkNodeKnows({ ...place, name: "ForecastCommitted" });
		throw notFound("The market has no such entry", "envelopes.unknown_entry");
	}
	// A node that is behind must not make a buyer pay again or give up.
	if (!purchase.hasBought)
		await checkNodeKnows({ ...place, name: "ForecastBought", account: buyer });
	return purchase;
}
