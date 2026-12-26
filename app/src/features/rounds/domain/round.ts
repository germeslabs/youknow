import {
	EntryStatus,
	entryState,
	findFeed,
	type RoundPhase,
	RoundStatus,
	roundPhase,
} from "@youknow/shared";

type Hex = `0x${string}`;

/** Place of an event in the chain. Lists are ordered by it, newest first. */
export type Position = { block: number; logIndex: number };

/** What the events of a round say. Integers are decimal strings, as in the database. */
export type RoundRecord = {
	chainId: number;
	market: Hex;
	roundId: string;
	position: Position;
	opened: {
		start: string;
		end: string;
		revealWindow: string;
		voidDelay: string;
		benchmark: Hex;
		assets: Hex[];
	};
	openedTx: Hex;
	settled: {
		outcomes: string;
		settledAt: string;
		revealDeadline: string;
		startPrices: string[];
		endPrices: string[];
	} | null;
	settledTx: Hex | null;
	isVoided: boolean;
	entryCount: number;
	purchaseCount: number;
};

/** What the events of an entry say. */
export type EntryRecord = {
	chainId: number;
	market: Hex;
	roundId: string;
	entryId: string;
	position: Position;
	committed: {
		seller: Hex;
		commitHash: Hex;
		price: string;
		collateral: string;
		maxCopies: string;
	};
	committedTx: Hex;
	sold: number;
	revealed: { probs: string[]; score: string } | null;
	isMarkedUnrevealed: boolean;
};

export const roundKinds = ["demo", "hour", "day", "week", "month"] as const;
export type RoundKind = (typeof roundKinds)[number];

const HOUR = 3600;
const DAY = 24 * HOUR;

export function roundKind(seconds: number): RoundKind {
	if (seconds <= HOUR / 2) return "demo";
	if (seconds <= DAY / 2) return "hour";
	if (seconds <= 3 * DAY) return "day";
	return seconds <= 14 * DAY ? "week" : "month";
}

export function phaseOf(
	{ opened, settled, isVoided }: RoundRecord,
	now: bigint,
): RoundPhase {
	return roundPhase(
		{
			status: isVoided
				? RoundStatus.Voided
				: settled
					? RoundStatus.Settled
					: RoundStatus.Open,
			start: BigInt(opened.start),
			end: BigInt(opened.end),
			settledAt: BigInt(settled?.settledAt ?? 0),
			revealWindow: BigInt(opened.revealWindow),
		},
		now,
	);
}

/** A round as everybody sees it, ready for JSON. Prices are oracle integers: the dollars are `price * 10 ** expo`. */
export function toRound(record: RoundRecord, now: bigint) {
	const { opened, settled } = record;
	const [start, end] = [Number(opened.start), Number(opened.end)];
	return {
		chainId: record.chainId,
		market: record.market,
		roundId: record.roundId,
		kind: roundKind(end - start),
		phase: phaseOf(record, now),
		start,
		end,
		revealDeadline: settled ? Number(settled.revealDeadline) : null,
		voidAfter: end + Number(opened.voidDelay),
		benchmark: opened.benchmark,
		assets: opened.assets.map((feedId, index) => {
			const feed = findFeed(feedId);
			return {
				feedId,
				symbol: feed?.symbol ?? null,
				expo: feed?.expo ?? null,
				startPrice: settled?.startPrices[index] ?? null,
				endPrice: settled?.endPrices[index] ?? null,
				up: settled
					? ((BigInt(settled.outcomes) >> BigInt(index)) & 1n) === 1n
					: null,
			};
		}),
		entryCount: record.entryCount,
		purchaseCount: record.purchaseCount,
		openedTx: record.openedTx,
		settledTx: record.settledTx,
	};
}

export type Round = ReturnType<typeof toRound>;

/** Fixed in the contract. 10,000,000,000 is 100% of the price. */
const UNREVEALED_SCORE = "-16000000000";
const MIN_PROBABILITY = 2000;
const MAX_PROBABILITY = 8000;

/**
 * An entry as everybody sees it, ready for JSON. Its forecast comes only from the event of the reveal. `asOf` is the time
 * up to which its market is complete.
 */
export function toEntry(
	record: EntryRecord,
	round: Pick<Round, "phase" | "revealDeadline">,
	asOf: number | null,
	envelopeReady: boolean,
) {
	const { committed, revealed } = record;
	const status = revealed
		? EntryStatus.Revealed
		: record.isMarkedUnrevealed
			? EntryStatus.Unrevealed
			: EntryStatus.Committed;
	// The reveal can be in the chain already and not in our data yet. A seller must not get −160% for our delay.
	const isUncertain =
		status === EntryStatus.Committed &&
		round.phase === "closed" &&
		(asOf ?? 0) < (round.revealDeadline ?? 0);
	const state = isUncertain ? "sealed" : entryState(status, round.phase);
	return {
		chainId: record.chainId,
		market: record.market,
		roundId: record.roundId,
		entryId: record.entryId,
		seller: committed.seller,
		commitHash: committed.commitHash,
		price: committed.price,
		collateral: committed.collateral,
		sold: record.sold,
		maxCopies: Number(committed.maxCopies),
		envelopeReady,
		state,
		/** As they are scored: the contract clips them to 20-80%. */
		probs:
			revealed?.probs.map((value) =>
				Math.min(Math.max(Number(value), MIN_PROBABILITY), MAX_PROBABILITY),
			) ?? null,
		score:
			state === "unrevealed" ? UNREVEALED_SCORE : (revealed?.score ?? null),
		committedTx: record.committedTx,
	};
}

export type Entry = ReturnType<typeof toEntry>;

/** The time up to which several markets are all complete. Null while one of them was never read completely. */
export function earliest(times: readonly (number | null)[]): number | null {
	return times.length === 0 || times.includes(null)
		? null
		: Math.min(...times.map(Number));
}
