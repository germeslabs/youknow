import type { Deployment, Envelope } from "@youknow/shared";
import {
	conflict,
	forbidden,
	notFound,
	unauthorized,
} from "#/core/errors/app-error";
import type { CheckNodeKnows } from "#/core/ports/node-check";
import type { OpenRequest } from "../domain/envelope";
import type { EnvelopeStore } from "../ports/envelope-store";
import type { MarketReader } from "../ports/market-reader";

/** A signature that somebody finds later must be useless. */
const MAX_REQUEST_SECONDS = 300;

type Deps = {
	findMarket: (chainId: number, market: string) => Deployment | undefined;
	reader: Pick<MarketReader, "loadPurchase" | "isSignedByBuyer">;
	checkNodeKnows: CheckNodeKnows;
	store: Pick<EnvelopeStore, "loadForEntry">;
	logError: (message: string) => void;
};

/**
 * Gives a buyer the forecast they paid for, once its round has started and nobody can buy or commit any more. The
 * order of the checks matters: only the buyer learns whether they bought.
 */
export async function openForecast(
	{ findMarket, reader, checkNodeKnows, store, logError }: Deps,
	request: OpenRequest,
): Promise<Envelope> {
	const { chainId, market, entryId, buyer, expiresAt } = request;
	const deployment = findMarket(chainId, market);
	if (!deployment)
		throw notFound("We do not serve this market", "envelopes.unknown_market");
	const purchase = await reader.loadPurchase(deployment, entryId, buyer);
	if (!purchase) {
		await checkNodeKnows({
			chainId,
			market,
			name: "ForecastCommitted",
			entryId,
		});
		throw notFound("The market has no such entry", "envelopes.unknown_entry");
	}

	const secondsLeft = expiresAt - Number(purchase.now);
	if (secondsLeft < 0)
		throw unauthorized("The signature has expired", "envelopes.expired");
	if (secondsLeft > MAX_REQUEST_SECONDS)
		throw unauthorized(
			`expiresAt is more than ${MAX_REQUEST_SECONDS} seconds after the latest block`,
			"envelopes.valid_too_long",
		);
	if (!(await reader.isSignedByBuyer(request)))
		throw unauthorized(
			"The signature does not belong to the buyer or is for another text",
			"envelopes.bad_signature",
		);
	if (!purchase.hasBought) {
		await checkNodeKnows({
			chainId,
			market,
			name: "ForecastBought",
			entryId,
			account: buyer,
		});
		throw forbidden("You have not bought this entry", "envelopes.not_bought");
	}
	if (purchase.now < purchase.start)
		throw conflict(
			`The forecast opens when the round starts, at ${purchase.start}. Repeat then`,
			"envelopes.round_not_started",
		);

	const envelope = await store.loadForEntry({ chainId, market, ...purchase });
	if (envelope) return envelope;
	logError(`A buyer paid for entry ${entryId} but its forecast is not stored`);
	throw notFound(
		"The seller has not given this forecast to the server",
		"envelopes.not_stored",
	);
}
