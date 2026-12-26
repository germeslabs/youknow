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
import {
	type createPendingEnvelopes,
	MAX_UNUSED,
} from "../domain/pending-envelopes";
import type { EnvelopeStore } from "../ports/envelope-store";
import type { MarketReader } from "../ports/market-reader";

type Deps = {
	findMarket: (chainId: number, market: string) => Deployment | undefined;
	reader: Pick<MarketReader, "loadRound" | "loadCommitHash">;
	checkNodeKnows: CheckNodeKnows;
	pending: ReturnType<typeof createPendingEnvelopes>;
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
	{
		findMarket,
		reader,
		checkNodeKnows,
		store,
		pending,
		generateSalt,
		clock,
	}: Deps,
	input: SubmitEnvelopeInput,
	network: string,
): Promise<StoredEnvelope> {
	const deployment = findMarket(input.chainId, input.market);
	if (!deployment)
		throw notFound("We do not serve this market", "envelopes.unknown_market");

	const envelope = withHash({
		...input,
		market: deployment.market,
		salt: input.salt ?? generateSalt(),
	});
	if (store.has(envelope)) return envelope;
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

	const loadCommitHash = async (account: `0x${string}`) => {
		const committed = await reader.loadCommitHash(deployment, roundId, account);
		if (!committed)
			await checkNodeKnows({
				chainId,
				market,
				name: "ForecastCommitted",
				roundId,
				account,
			});
		return committed;
	};

	const quota = pending(envelope, round, network);
	const started = round.now >= round.start;
	// Another request can have saved this forecast during a contract read. Keep the duplicate
	// check, the SQLite transaction and counting a new row synchronous.
	const savePending = () => {
		if (store.has(envelope)) return true;
		if (quota.full()) return false;
		if (
			!store.save(envelope, {
				createdAt: clock.now(),
				limit: MAX_ENVELOPES_PER_ROUND,
			})
		)
			return false;
		quota.count();
		return true;
	};
	if (!started && savePending()) return envelope;

	// A matching entry always gets its forecast, even after the start or above either limit.
	const limited = quota.full();
	const committed = await loadCommitHash(seller);
	if (committed === envelope.commitHash) {
		store.save(envelope, {
			createdAt: clock.now(),
			limit: Number.POSITIVE_INFINITY,
		});
		return envelope;
	}
	if (started)
		throw conflict(
			"The round has started. Only the forecast of an existing entry is accepted now",
			"envelopes.round_started",
		);
	if (limited) {
		await quota.refresh(async (account) =>
			account === seller ? committed : loadCommitHash(account),
		);
		if (savePending()) return envelope;
		if (quota.full())
			throw tooMany(
				`This network has ${MAX_UNUSED} forecasts without an entry in this round. Commit one before preparing another`,
				"envelopes.too_many_unused",
			);
	}
	throw tooMany(
		"This round has too many forecasts without an entry",
		"envelopes.round_full",
	);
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
