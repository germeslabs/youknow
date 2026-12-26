import { expect, it } from "vitest";
import { type PastEntry, toSellerStats } from "./seller-stats";

/** `up` has the result of every asset. */
function past(
	probs: number[] | null,
	up: boolean[],
	score: string,
	change: Partial<PastEntry["round"]> & { soldToOthers?: number } = {},
): PastEntry {
	const { soldToOthers = 0, ...round } = change;
	return {
		round: {
			kind: "hour",
			phase: "closed",
			assets: up.map((value) => ({ up: value })),
			...round,
		},
		entry: { state: probs ? "revealed" : "unrevealed", probs, score },
		soldToOthers,
	};
}

/** The example of docs/specs/backend.md, section 7. */
const example = [
	past([7000, 4000], [true, true], "900000000", { soldToOthers: 2 }),
	past([5200, 8000], [false, true], "3412800000"),
	past(null, [true, true], "-16000000000"),
	past([8000, 5000], [false, true], "-7520000000", { soldToOthers: 3 }),
];

it("computes the example of the specification", () => {
	expect(toSellerStats("hour", example)).toEqual({
		kind: "hour",
		rounds: 4,
		soldRounds: 2,
		unrevealedRounds: 1,
		calls: 4,
		accuracy: 5000,
		confidence: 7250,
		avgScore: "-4801800000",
	});
});

it("leaves out other kinds, voided rounds and forecasts that are not known yet", () => {
	const sealed = past([7000], [true], "1");
	sealed.entry = { state: "sealed", probs: null, score: null };
	expect(
		toSellerStats("hour", [
			past([7000], [true], "1", { kind: "demo" }),
			past(null, [true], "0", { phase: "voided" }),
			sealed,
		]),
	).toBeNull();
	expect(toSellerStats("hour", [])).toBeNull();
});

it("does not count forecasts without a side, so they cannot dilute a bad history for free", () => {
	const bad = past([8000, 8000], [false, false], "-15040000000");
	const none = past([4500, 5500], [true, false], "-2890000000");
	expect(toSellerStats("hour", [none])).toBeNull();
	expect(toSellerStats("hour", [bad, none, none])).toEqual(
		toSellerStats("hour", [bad]),
	);
});

it("shows a seller who reveals only the right forecasts", () => {
	const right = past([8000], [true], "8560000000");
	const hidden = past(null, [false], "-16000000000");
	expect(toSellerStats("hour", [right, hidden, hidden, hidden])).toMatchObject({
		rounds: 4,
		unrevealedRounds: 3,
		accuracy: 10_000,
		avgScore: "-9860000000",
	});
});

it("has no accuracy without a single call, and never shows it as zero", () => {
	expect(
		toSellerStats("hour", [past(null, [true], "-16000000000")]),
	).toMatchObject({ rounds: 1, calls: 0, accuracy: null, confidence: null });
});

it.each([
	[4499, false, 1, 10_000],
	[4500, false, 0, null],
	[5500, true, 0, null],
	[5501, true, 1, 10_000],
	[3000, false, 1, 10_000],
	[7000, false, 1, 0],
])("reads %i with the price higher: %s", (probability, up, calls, accuracy) => {
	const stats = toSellerStats("hour", [past([probability], [up], "5")]);
	expect([stats?.calls ?? 0, stats?.accuracy ?? null]).toEqual([
		calls,
		accuracy,
	]);
});

it("rounds the shares to whole basis points", () => {
	const right = past([7000], [true], "1");
	const wrong = past([8000], [false], "-1");
	expect(toSellerStats("hour", [right, right, wrong])).toMatchObject({
		accuracy: 6667,
		confidence: 7333,
	});
});

it("rounds the mean score toward zero", () => {
	expect(
		toSellerStats("hour", [
			past([7000], [true], "1"),
			past([7000], [false], "-2"),
		])?.avgScore,
	).toBe("0");
});
