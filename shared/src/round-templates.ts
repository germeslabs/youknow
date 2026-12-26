import { feeds } from "./feeds";

/** Everything about a round except its start. Times are in seconds. */
export type RoundTemplate = {
	duration: number;
	revealWindow: number;
	voidDelay: number;
	assets: readonly `0x${string}`[];
	benchmark: `0x${string}`;
};

const assets = feeds.map(({ id }) => id);
/** Not a feed: the contract reads zero as the US dollar. */
const dollar = `0x${"0".repeat(64)}` as const;

export const roundTemplates = {
	/** The series: starts on the hour, and leaves 5 minutes for settlement before the next one. */
	hour: { duration: 55 * 60, revealWindow: 60 * 60, voidDelay: 6 * 60 * 60, assets, benchmark: dollar },
	/** The round that the jury watches from start to payouts. */
	demo: { duration: 10 * 60, revealWindow: 10 * 60, voidDelay: 60 * 60, assets, benchmark: dollar },
} satisfies Record<string, RoundTemplate>;

export type RoundTemplateName = keyof typeof roundTemplates;
