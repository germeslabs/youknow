import { SCORE_SCALE } from "@youknow/shared";
import { type AssetForecast, assetName, describeForecast } from "./forecast";
import { formatReference } from "./market";
import { formatPrice, formatTime } from "./money";

type Hex = `0x${string}`;

export const roundPhases = [
	"open",
	"live",
	"awaiting",
	"reveal",
	"closed",
	"voided",
] as const;
export type RoundPhase = (typeof roundPhases)[number];

export type RoundData = {
	chainId: number;
	market: Hex;
	roundId: string;
	kind: string;
	phase: RoundPhase;
	start: number;
	end: number;
	revealDeadline: number | null;
	/** A feed id, or zero for the US dollar. */
	benchmark: Hex;
	assets: readonly {
		feedId: Hex;
		expo: number | null;
		startPrice: string | null;
		endPrice: string | null;
		up: boolean | null;
	}[];
	entryCount: number;
	purchaseCount: number;
};

export type SellerStatsData = {
	rounds: number;
	soldRounds: number;
	unrevealedRounds: number;
	calls: number;
	accuracy: number | null;
	confidence: number | null;
	avgScore: string;
};

export type EntryData = {
	chainId: number;
	market: Hex;
	entryId: string;
	seller: Hex;
	commitHash: Hex;
	price: string;
	sold: number;
	maxCopies: number;
	/** Whether the server has the forecast and can deliver it. */
	envelopeReady: boolean;
	state: string;
	probs: readonly number[] | null;
	score: string | null;
	/** Null for a seller without history. Probabilities are in basis points. */
	sellerStats: SellerStatsData | null;
	testWallet: string | null;
};

export type RoundEntries = {
	entries: EntryData[];
	/** Whether a payment for a copy is accepted now: not in the last seconds before the start, nor while payments are paused. */
	isBuyable: boolean;
};

/** Place in a list, as the rounds slice counts it. */
export type Position = { block: number; logIndex: number };
export type Page = {
	nextCursor: Position | null;
	/** The time in the chain up to which the data is complete. Null when nothing was read yet. */
	asOf: number | null;
	/** Time of the latest block. */
	now: number;
};

/** The worker reads events every 10 seconds and reports a problem after the same minute. */
const NORMAL_DELAY_SECONDS = 60;

/** What an agent must know about old data: an empty list from a stopped reader is not "nothing there". */
export function describeDelay({
	asOf,
	now,
}: Pick<Page, "asOf" | "now">): string | undefined {
	if (asOf === null)
		return "The market has not been read completely yet, so this answer can be incomplete. Try again later.";
	if (now - asOf > NORMAL_DELAY_SECONDS)
		return `The data is old: it is complete only up to ${formatTime(BigInt(asOf))}. Newer rounds, entries and results are missing.`;
	return undefined;
}

/** What the assets are compared with: the US dollar, or another asset. */
export const benchmarkName = (benchmark: Hex) =>
	/^0x0+$/.test(benchmark) ? "USD" : assetName(benchmark);

export function describeRound(round: RoundData) {
	return {
		round: formatReference({ ...round, id: BigInt(round.roundId) }),
		kind: round.kind,
		phase: round.phase,
		start: round.start,
		end: round.end,
		revealDeadline: round.revealDeadline,
		benchmark: benchmarkName(round.benchmark),
		assets: round.assets.map(({ feedId, expo, startPrice, endPrice, up }) => ({
			asset: assetName(feedId),
			startPrice: formatPrice(startPrice, expo),
			endPrice: formatPrice(endPrice, expo),
			endedHigher: up,
		})),
		entryCount: round.entryCount,
		purchaseCount: round.purchaseCount,
	};
}

export function describeEntry(
	round: RoundData & Pick<RoundEntries, "isBuyable">,
	entry: EntryData,
) {
	const copiesLeft = Math.max(entry.maxCopies - entry.sold, 0);
	const forecast: AssetForecast[] | null =
		entry.probs &&
		describeForecast(
			round.assets.map(({ feedId }) => feedId),
			entry.probs,
		);
	return {
		entry: formatReference({ ...entry, id: BigInt(entry.entryId) }),
		seller: entry.seller,
		price: entry.price,
		copiesLeft,
		isForSale: round.isBuyable && entry.envelopeReady && copiesLeft > 0,
		envelopeReady: entry.envelopeReady,
		state: entry.state,
		commitHash: entry.commitHash,
		forecast,
		scorePercent: entry.score === null ? null : toPercent(entry.score),
		testWallet: entry.testWallet,
		sellerStats: entry.sellerStats && describeSellerStats(entry.sellerStats),
	};
}

export function describeSellerStats(stats: SellerStatsData) {
	return {
		rounds: stats.rounds,
		soldRounds: stats.soldRounds,
		unrevealedRounds: stats.unrevealedRounds,
		calls: stats.calls,
		accuracy: stats.accuracy,
		confidence: stats.confidence,
		avgScorePercent: toPercent(stats.avgScore),
	};
}

export const toPercent = (score: string) =>
	(Number(score) * 100) / Number(SCORE_SCALE);

/** Below this a good result says little: a guess is right in at least 7 of 10 calls one time in six. */
export const SHORT_HISTORY = 30;

/** What a buyer must hear about the sellers on a page, because the numbers alone look more certain than they are. */
export function describeSellers(
	entries: readonly Pick<EntryData, "sellerStats" | "testWallet">[],
): string {
	const without = entries.filter((entry) => !entry.sellerStats).length;
	const short = entries.filter(
		({ sellerStats }) =>
			sellerStats &&
			Math.min(sellerStats.rounds, sellerStats.calls) < SHORT_HISTORY,
	).length;
	const tests = entries.filter((entry) => entry.testWallet).length;
	return [
		without && ` No history in rounds of this kind: ${without} of them.`,
		short &&
			` Fewer than ${SHORT_HISTORY} rounds or calls, which proves little: ${short} of them.`,
		tests &&
			` From our own test wallets, with forecasts made by a script: ${tests} of them.`,
	]
		.filter(Boolean)
		.join("");
}
