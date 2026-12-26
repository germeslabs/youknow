import { type Deployment, MIN_SALE_PRICE, PRICE_STEP } from "@youknow/shared";
import {
	conflict,
	notFound,
	paymentRequired,
	unavailable,
	validation,
} from "#/core/errors/app-error";
import type { CheckNodeKnows } from "#/core/ports/node-check";
import {
	type Authorization,
	hasValidCollateral,
	hasValidPrice,
	isTooLate,
	latestValidBefore,
	type Order,
	type Quote,
} from "../domain/order";
import type {
	EntryFacts,
	FindEnvelope,
	MarketReader,
	RoundFacts,
} from "../ports/market-reader";

export type QuoteDeps = {
	findMarket: (chainId: number, market: string) => Deployment | undefined;
	reader: MarketReader;
	checkNodeKnows: CheckNodeKnows;
	hasEnvelope: FindEnvelope;
	/** Whether the worker is there to send payments. */
	canSendPayments: () => boolean;
};

export type LoadedOrder = {
	deployment: Deployment;
	quote: Quote;
	round: RoundFacts;
	entry: EntryFacts | undefined;
};

export function servedMarket(
	{ findMarket }: Pick<QuoteDeps, "findMarket">,
	{ chainId, market }: Order,
): Deployment {
	const deployment = findMarket(chainId, market);
	if (deployment) return deployment;
	throw notFound("We do not serve this market", "payments.unknown_market");
}

/** Checks the order itself and reads what it costs. Says nothing yet about whether it can still be made. */
export async function loadOrder(
	{
		findMarket,
		reader,
		checkNodeKnows,
	}: Pick<QuoteDeps, "findMarket" | "reader" | "checkNodeKnows">,
	order: Order,
): Promise<LoadedOrder> {
	const deployment = servedMarket({ findMarket }, order);
	if (order.kind === "commit" && !hasValidPrice(order))
		throw validation(
			`The price must be a multiple of ${PRICE_STEP} and at least ${MIN_SALE_PRICE} base units: 1 USDC is 1000000`,
			"payments.bad_price",
		);
	if (order.kind === "commit" && !hasValidCollateral(order))
		throw validation(
			"The collateral must cover at least one copy: 1.6 of the price",
			"payments.bad_collateral",
		);

	const entry =
		order.kind === "buy"
			? await reader.loadEntry(deployment, order.entryId)
			: undefined;
	const { chainId, market } = order;
	if (order.kind === "buy" && !entry) {
		const { entryId } = order;
		await checkNodeKnows({
			chainId,
			market,
			name: "ForecastCommitted",
			entryId,
		});
		throw notFound(
			"The market has no such entry. If it was made a moment ago, try again",
			"payments.unknown_entry",
		);
	}
	const roundId = order.kind === "buy" ? (entry?.roundId ?? 0n) : order.roundId;
	const round = await reader.loadRound(deployment, roundId);
	if (!round) {
		await checkNodeKnows({ chainId, market, name: "RoundOpened", roundId });
		throw notFound(
			"The market has no such round. If it was opened a moment ago, try again",
			"payments.unknown_round",
		);
	}
	const price = order.kind === "buy" ? (entry?.price ?? 0n) : order.price;
	return {
		deployment,
		round,
		entry,
		quote: {
			order,
			roundId,
			forecast: entry && {
				roundId,
				seller: entry.seller,
				commitHash: entry.commitHash,
			},
			price,
			amount: order.kind === "buy" ? price : order.collateral,
			payTo: deployment.market,
			usdc: deployment.usdc,
			validUntil: latestValidBefore(round.now, round.start),
			now: round.now,
		},
	};
}

/** Throws when a new payment for this order cannot be accepted now. `seller` is known once a commit is signed. */
export async function checkOrderIsPossible(
	{ hasEnvelope, canSendPayments }: QuoteDeps,
	{ quote, round, entry }: LoadedOrder,
	seller?: `0x${string}`,
): Promise<void> {
	const { order } = quote;
	if (!canSendPayments())
		throw unavailable(
			"Payments are paused. Nothing was taken, try again later",
			"payments.paused",
		);
	if (!round.isOpen || isTooLate(order.kind, round.now, round.start))
		throw conflict(
			"It is too late for this round: it starts in a moment or has started",
			"payments.too_late",
		);
	if (entry && !entry.hasCopies)
		throw conflict("Every copy of this entry is sold", "payments.sold_out");

	const envelope =
		entry ?? (order.kind === "commit" ? { ...order, seller } : undefined);
	const isDeliverable =
		envelope !== undefined &&
		(await hasEnvelope({
			chainId: order.chainId,
			market: order.market,
			roundId: quote.roundId,
			commitHash: envelope.commitHash,
			...(envelope.seller ? { seller: envelope.seller } : {}),
		}));
	if (!isDeliverable)
		throw conflict(
			order.kind === "buy"
				? "The seller has not given the forecast to this server, so it could not be delivered"
				: "Submit the forecast first: POST /api/envelopes, with the wallet that pays as the seller",
			"payments.no_forecast",
		);
}

/** Throws when USDC would refuse this payment. */
export async function checkWallet(
	{ reader }: Pick<QuoteDeps, "reader">,
	{ deployment, quote }: LoadedOrder,
	payment: Pick<Authorization, "from" | "nonce">,
): Promise<void> {
	const wallet = await reader.loadWallet(deployment, payment);
	if (wallet.isNonceUsed)
		throw paymentRequired(
			quote.order.kind === "commit"
				? "This payment was already used or cancelled. Commit the forecast again with a new salt"
				: "This payment was already used or cancelled",
			"payments.used",
		);
	if (wallet.balance < quote.amount)
		throw paymentRequired(
			"The wallet has too little USDC",
			"payments.too_little_usdc",
		);
}

/** What has to be signed for this order. Refuses at once when a payment would be refused anyway. */
export async function quoteOrder(
	deps: QuoteDeps,
	order: Order,
): Promise<Quote> {
	const loaded = await loadOrder(deps, order);
	await checkOrderIsPossible(deps, loaded);
	return loaded.quote;
}
