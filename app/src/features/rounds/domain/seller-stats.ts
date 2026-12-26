import {
	type AssetForecast,
	type AssetStats,
	measureCalls,
	toAssetStats,
	toCall,
} from "./asset-stats";
import {
	type Entry,
	type EntryRecord,
	type Round,
	type RoundKind,
	toEntry,
} from "./round";

/** An entry with its round, as everybody sees them. */
type KnownEntry = {
	round: Pick<Round, "kind" | "phase"> & {
		assets: readonly Pick<
			Round["assets"][number],
			"feedId" | "symbol" | "up"
		>[];
	};
	entry: Pick<Entry, "state" | "probs" | "score">;
};

export type PastEntry = KnownEntry & {
	/** Copies that another address than the seller bought. */
	soldToOthers: number;
};

/** An entry with the copies that other addresses bought. */
export type SellerEntryRecord = EntryRecord & { soldToOthers: number };

/** The entry, or none when its state is not certain yet. `asOf` is the time up to which its market is complete. */
export function toKnownEntries(
	record: EntryRecord,
	round: Round,
	asOf: number,
): KnownEntry[] {
	const entry = toEntry(record, round.phase, false);
	// The reveal can be in the chain already and not in our data yet. A seller must not get −160% for our delay.
	const isUncertain =
		entry.state === "unrevealed" &&
		!record.isMarkedUnrevealed &&
		asOf < (round.revealDeadline ?? 0);
	return isUncertain ? [] : [{ round, entry }];
}

export function toPastEntries(
	record: SellerEntryRecord,
	round: Round,
	asOf: number,
): PastEntry[] {
	const { soldToOthers } = record;
	return toKnownEntries(record, round, asOf).map((known) => ({
		...known,
		soldToOthers,
	}));
}

/** What is known about a seller from rounds of one kind. The formulas are in docs/specs/backend.md, section 7. */
export type SellerStats = {
	kind: RoundKind;
	rounds: number;
	soldRounds: number;
	/** The reveal is up to the seller, so without this number the misses could be hidden. */
	unrevealedRounds: number;
	/** How many times the seller took a side on an asset. `accuracy` and `confidence` are about these. */
	calls: number;
	/** Basis points. Null without calls, never zero. */
	accuracy: number | null;
	confidence: number | null;
	/** 10,000,000,000 is 100% of the price. */
	avgScore: string;
	/** The same entries, one element for each asset. */
	assets: AssetStats[];
};

/** The entries that count in rounds of this kind, with their forecast of every asset. */
function selectCounted<Known extends KnownEntry>(
	kind: RoundKind,
	entries: readonly Known[],
): (Known & { forecasts: AssetForecast[] })[] {
	return entries.flatMap((known) => {
		const { round, entry } = known;
		if (round.kind !== kind || round.phase === "voided") return [];
		if (entry.state !== "revealed" && entry.state !== "unrevealed") return [];
		// A reveal without a result: the worker missed the event of the settlement.
		if (
			entry.state === "revealed" &&
			round.assets.some(({ up }) => up === null)
		)
			return [];
		const forecasts = round.assets.map(({ feedId, symbol, up }, index) => ({
			feedId,
			symbol,
			up,
			probability: entry.probs?.[index] ?? null,
		}));
		// Free when unsold and close to zero on average: it would only make a history longer and a bad mean better.
		if (entry.state === "revealed" && !forecasts.some(toCall)) return [];
		return [{ ...known, forecasts }];
	});
}

/** Null without history: that is not a zero. */
export function toSellerStats(
	kind: RoundKind,
	past: readonly PastEntry[],
): SellerStats | null {
	const counted = selectCounted(kind, past);
	if (counted.length === 0) return null;
	const forecasts = counted.flatMap((entry) => entry.forecasts);
	const total = counted.reduce(
		(sum, { entry }) => sum + BigInt(entry.score ?? 0),
		0n,
	);
	return {
		kind,
		rounds: counted.length,
		soldRounds: counted.filter(({ soldToOthers }) => soldToOthers > 0).length,
		unrevealedRounds: counted.filter(
			({ entry }) => entry.state === "unrevealed",
		).length,
		...measureCalls(forecasts.flatMap((forecast) => toCall(forecast) ?? [])),
		avgScore: String(total / BigInt(counted.length)),
		assets: toAssetStats(forecasts),
	};
}

/** How the forecasts that an account bought did, from rounds of one kind. */
export type BoughtStats = { kind: RoundKind; assets: AssetStats[] };

/** Null without purchases that count. The rules are the same as for the entries of a seller. */
export function toBoughtStats(
	kind: RoundKind,
	bought: readonly KnownEntry[],
): BoughtStats | null {
	const counted = selectCounted(kind, bought);
	if (counted.length === 0) return null;
	return {
		kind,
		assets: toAssetStats(counted.flatMap((entry) => entry.forecasts)),
	};
}
