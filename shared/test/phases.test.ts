import { expect, it } from "vitest";
import { EntryStatus, entryState, RoundStatus, roundPhase } from "../src/phases";

const round = { status: RoundStatus.Open, start: 100n, end: 200n, settledAt: 0n, revealWindow: 60n };
const settled = { ...round, status: RoundStatus.Settled, settledAt: 210n };

it.each([
	[round, 99n, "open"],
	[round, 100n, "live"],
	[round, 199n, "live"],
	[round, 200n, "awaiting"],
	[settled, 269n, "reveal"],
	[settled, 270n, "closed"],
	[{ ...round, status: RoundStatus.Voided }, 99n, "voided"],
] as const)("round %o at %s is %s", (state, now, phase) => {
	expect(roundPhase(state, now)).toBe(phase);
});

it.each([
	[EntryStatus.Committed, "reveal", "sealed"],
	[EntryStatus.Committed, "closed", "unrevealed"],
	[EntryStatus.Committed, "voided", "voided"],
	[EntryStatus.Revealed, "reveal", "revealed"],
	[EntryStatus.Unrevealed, "closed", "unrevealed"],
] as const)("entry with status %s in phase %s is %s", (status, phase, state) => {
	expect(entryState(status, phase)).toBe(state);
});

it("refuses ids that do not exist", () => {
	expect(() => roundPhase({ ...round, status: RoundStatus.None }, 0n)).toThrow();
	expect(() => entryState(EntryStatus.None, "open")).toThrow();
});
