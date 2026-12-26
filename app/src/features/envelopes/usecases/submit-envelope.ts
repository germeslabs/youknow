import { type Deployment, type Envelope, hashForecast } from "@youknow/shared";
import {
	conflict,
	notFound,
	tooMany,
	validation,
} from "#/core/errors/app-error";
import type { IClock } from "#/core/ports/clock";
import type { CheckNodeKnows } from "#/core/ports/node-check";
import {
	MAX_ENVELOPES_PER_ROUND,
	type StoredEnvelope,
} from "../domain/envelope";
import type { EnvelopeStore } from "../ports/envelope-store";
import type { MarketReader } from "../ports/market-reader";

type Deps = {
	findMarket: (chainId: number, market: string) => Deployment | undefined;
	reader: Pick<MarketReader, "loadRound" | "loadCommitHash">;
	checkNodeKnows: CheckNodeKnows;
	store: Pick<EnvelopeStore, "has" | "save">;
	generateSalt: () => `0x${string}`;
	clock: IClock;
};

/** Without a salt the server makes one, and the caller must keep what is returned. */
export type SubmitEnvelopeInput = Omit<Envelope, "salt"> & {
	salt?: `0x${string}` | undefined;
};

/**
 * Keeps a seller's forecast before it is committed, so that the server can deliver and reveal it. The contract cannot
 * check the number of probabilities: a wrong one could be sold but never revealed, and the seller would lose the
 * collateral. No message here may contain probabilities or the salt.
 */
export async function submitEnvelope(
	{ findMarket, reader, checkNodeKnows, store, generateSalt, clock }: Deps,
	input: SubmitEnvelopeInput,
): Promise<StoredEnvelope> {
	const deployment = findMarket(input.chainId, input.market);
	if (!deployment)
		throw notFound("We do not serve this market", "envelopes.unknown_market");

	const envelope = withHash({
		...input,
		market: deployment.market,
		salt: input.salt ?? generateSalt(),
	});
	if (await store.has(envelope)) return envelope;
	const { chainId, market, roundId, seller } = envelope;

	const round = await reader.loadRound(deployment, roundId);
	if (!round) {
		await checkNodeKnows({ chainId, market, name: "RoundOpened", roundId });
		throw notFound(
			"The market has no such round. If it was opened a moment ago, try again",
			"envelopes.unknown_round",
		);
	}
	if (envelope.probs.length !== round.assets.length)
		throw validation(
			`This round needs exactly ${round.assets.length} probabilities, one for each asset`,
			"envelopes.wrong_length",
		);

	const hasEntry = async () => {
		const committed = await reader.loadCommitHash(deployment, roundId, seller);
		if (!committed)
			await checkNodeKnows({
				chainId,
				market,
				name: "ForecastCommitted",
				roundId,
				account: seller,
			});
		return committed === envelope.commitHash;
	};

	if (round.now >= round.start && !(await hasEntry()))
		throw conflict(
			"The round has started. Only the forecast of an existing entry is accepted now",
			"envelopes.round_started",
		);

	const createdAt = clock.now();
	if (await store.save(envelope, { createdAt, limit: MAX_ENVELOPES_PER_ROUND }))
		return envelope;
	if (!(await hasEntry()))
		throw tooMany(
			"This round has too many forecasts without an entry",
			"envelopes.round_full",
		);
	await store.save(envelope, { createdAt, limit: Number.POSITIVE_INFINITY });
	return envelope;
}

/** The library puts a value of a wrong size into its message, and that message must not reach the log. */
function withHash(envelope: Envelope): StoredEnvelope {
	try {
		return { ...envelope, commitHash: hashForecast(envelope) };
	} catch {
		throw validation(
			"A probability, the salt or an address has a wrong size",
			"envelopes.bad_forecast",
		);
	}
}
