/**
 * What became of one call. A cancelled round has no side, and neither has a call from 45% to 55%:
 * docs/specs/backend.md, section 7.
 */
export type CallResult = "right" | "wrong" | "never-opened" | "no-side";

export type PastRound = {
	id: string;
	/** In the order of the round. */
	calls: readonly { symbol: string; result: CallResult }[];
};

/** Results of a seller. It exists only when the backend counts it: never fill it with a guess. */
export type SellerRecord = {
	/** Finished rounds, also those where the forecast was never opened. Whether a seller is new is decided by it. */
	rounds: number;
	/** Calls with a side in opened forecasts, and how many of them were right. */
	calls: number;
	right: number;
	/** Rounds where the forecast was never opened. They are not in `calls`. */
	neverOpened: number;
	/** The mean result of one forecast in percent of its price. Every forecast has the same weight. */
	averageScore: number;
	/** The name of our own wallet that sells test forecasts, or null. */
	testWallet: string | null;
	/** Oldest first. */
	recent: readonly PastRound[];
};

/** Fewer rounds say nothing about a seller. */
export const ENOUGH_ROUNDS = 5;

/** How sure a seller must be of a direction, in percent, so that the call has a side. */
const NO_SIDE = 55;
export const hasSide = (confidence: number) => confidence > NO_SIDE;

/** Right calls in whole percent. Null when there were no calls to count. */
export function percentRight({ calls, right }: SellerRecord): number | null {
	return calls === 0 ? null : Math.round((right / calls) * 100);
}

export const countRounds = (rounds: number) =>
	`${rounds} ${rounds === 1 ? "round" : "rounds"}`;
