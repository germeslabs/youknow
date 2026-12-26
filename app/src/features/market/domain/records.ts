/** What became of one call. A cancelled round and a call of exactly 50% have no side. */
export type CallResult = "right" | "wrong" | "never-opened" | "no-side";

export type PastRound = {
	id: string;
	/** In the order of the round. */
	calls: readonly { symbol: string; result: CallResult }[];
};

/** Results of a seller. It exists only when the backend counts it: never fill it with a guess. */
export type SellerRecord = {
	rounds: number;
	/** Calls that had a side, and how many of them were right. A call that was never opened counts as not right. */
	calls: number;
	right: number;
	neverOpened: number;
	/** Percent of the price. Above zero the seller earned money. */
	averageScore: number;
	/** Oldest first. */
	recent: readonly PastRound[];
};

/** Fewer rounds say nothing about a seller. */
export const ENOUGH_ROUNDS = 5;
/** Right calls, in percent. */
export const GOOD_PERCENT = 55;

export function shareRight({ calls, right }: SellerRecord): number {
	return calls === 0 ? 0 : right / calls;
}

export function hasEnoughRounds(record: SellerRecord | undefined): boolean {
	return record !== undefined && record.rounds >= ENOUGH_ROUNDS;
}

/** The better record first. Sellers with few or no rounds come after the others. */
export function compareRecords(
	a: SellerRecord | undefined,
	b: SellerRecord | undefined,
): number {
	const known = Number(hasEnoughRounds(b)) - Number(hasEnoughRounds(a));
	if (known !== 0) return known;
	if (!a || !b) return Number(Boolean(b)) - Number(Boolean(a));
	return shareRight(b) - shareRight(a) || b.averageScore - a.averageScore;
}
