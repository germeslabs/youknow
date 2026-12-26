/** `RoundStatus` and `EntryStatus` of the contract. 0 means that the id does not exist. */
export const RoundStatus = { None: 0, Open: 1, Settled: 2, Voided: 3 } as const;
export const EntryStatus = { None: 0, Committed: 1, Revealed: 2, Unrevealed: 3 } as const;

export type RoundPhase = "open" | "live" | "awaiting" | "reveal" | "closed" | "voided";
export type EntryState = "sealed" | "revealed" | "unrevealed" | "voided";

/** The fields of the contract's `Round` that decide the phase. Times are seconds since 1970. */
export type RoundTimes = {
	status: number;
	start: bigint;
	end: bigint;
	settledAt: bigint;
	revealWindow: bigint;
};

/** `now` is the time of the latest block, never the server clock: the contract compares with the same time. */
export function roundPhase(round: RoundTimes, now: bigint): RoundPhase {
	switch (round.status) {
		case RoundStatus.Open:
			if (now < round.start) return "open";
			return now < round.end ? "live" : "awaiting";
		case RoundStatus.Settled:
			return now < round.settledAt + round.revealWindow ? "reveal" : "closed";
		case RoundStatus.Voided:
			return "voided";
		default:
			throw new Error(`A round with status ${round.status} has no phase`);
	}
}

/**
 * In a closed round an entry without a score already counts as unrevealed, although nobody may have called
 * `markUnrevealed` yet. Otherwise a seller could hide a bad forecast that nobody bought.
 */
export function entryState(status: number, phase: RoundPhase): EntryState {
	if (status === EntryStatus.Revealed) return "revealed";
	if (status === EntryStatus.Unrevealed) return "unrevealed";
	if (status !== EntryStatus.Committed) throw new Error(`An entry with status ${status} has no state`);
	if (phase === "voided") return "voided";
	return phase === "closed" ? "unrevealed" : "sealed";
}
