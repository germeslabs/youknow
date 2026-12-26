/** Calls with a result: the seller took a side on a coin, and it was right or wrong. */
export type CallCount = { calls: number; rightCalls: number };

/** The share of right calls. Every place that shows it rounds it here, so the numbers of a seller agree. */
export const shareText = ({ calls, rightCalls }: CallCount) =>
	calls ? `${Math.round((rightCalls / calls) * 100)}%` : "–";
