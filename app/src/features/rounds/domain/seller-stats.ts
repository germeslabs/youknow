import { isUnsure } from "@youknow/shared";
import {
	type Entry,
	type EntryRecord,
	type Round,
	type RoundKind,
	toEntry,
} from "./round";

/** An entry of a seller with its round, as everybody sees them. */
export type PastEntry = {
	round: Pick<Round, "kind" | "phase"> & {
		assets: readonly Pick<Round["assets"][number], "up">[];
	};
	entry: Pick<Entry, "state" | "probs" | "score">;
	/** Copies that another address than the seller bought. */
	soldToOthers: number;
};

/** An entry with the copies that other addresses bought. */
export type SellerEntryRecord = EntryRecord & { soldToOthers: number };

/** One past entry, or none when its state is not certain yet. `asOf` is the time up to which its market is complete. */
export function toPastEntries(
	record: SellerEntryRecord,
	round: Round,
	asOf: number,
): PastEntry[] {
	const entry = toEntry(record, round.phase, false);
	// The reveal can be in the chain already and not in our data yet. A seller must not get −160% for our delay.
	const isUncertain =
		entry.state === "unrevealed" &&
		!record.isMarkedUnrevealed &&
		asOf < (round.revealDeadline ?? 0);
	return isUncertain
		? []
		: [{ round, entry, soldToOthers: record.soldToOthers }];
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
};

/** Null without history: that is not a zero. */
export function toSellerStats(
	kind: RoundKind,
	past: readonly PastEntry[],
): SellerStats | null {
	const counted = past.flatMap(({ round, entry, soldToOthers }) => {
		if (round.kind !== kind || round.phase === "voided") return [];
		if (entry.state === "unrevealed")
			return [
				{ calls: [], score: entry.score, soldToOthers, isUnrevealed: true },
			];
		if (entry.state !== "revealed") return [];
		const probs = entry.probs ?? [];
		const calls = probs.flatMap((probability, index) =>
			isUnsure(probability)
				? []
				: {
						confidence: Math.max(probability, 10_000 - probability),
						// By the result in the contract: with equal prices "not higher" is right.
						isRight: probability > 5000 === round.assets[index]?.up,
					},
		);
		// Free when unsold and close to zero on average: it would only make a history longer and a bad mean better.
		if (calls.length === 0) return [];
		return [{ calls, score: entry.score, soldToOthers, isUnrevealed: false }];
	});
	if (counted.length === 0) return null;
	const calls = counted.flatMap((entry) => entry.calls);
	const total = counted.reduce(
		(sum, { score }) => sum + BigInt(score ?? 0),
		0n,
	);
	const right = calls.filter(({ isRight }) => isRight).length;
	const confidence = calls.reduce((sum, call) => sum + call.confidence, 0);
	return {
		kind,
		rounds: counted.length,
		soldRounds: counted.filter(({ soldToOthers }) => soldToOthers > 0).length,
		unrevealedRounds: counted.filter(({ isUnrevealed }) => isUnrevealed).length,
		calls: calls.length,
		accuracy: calls.length ? Math.round((10_000 * right) / calls.length) : null,
		confidence: calls.length ? Math.round(confidence / calls.length) : null,
		avgScore: String(total / BigInt(counted.length)),
	};
}
