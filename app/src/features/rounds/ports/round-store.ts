import type { EntryRecord, Position, RoundRecord } from "../domain/round";

type Hex = `0x${string}`;
export type Page = { after: Position | undefined; limit: number };

/** Rounds and entries as the worker copied them from the contract events, about 10 seconds late. */
export type RoundStore = {
	/** Newest first, from all markets in the database. With `endsAfter` only rounds with a later end, past ones are not read. */
	listRounds: (page: Page, endsAfter?: bigint) => Promise<RoundRecord[]>;
	getRound: (
		chainId: number,
		market: Hex,
		roundId: bigint,
	) => Promise<RoundRecord | undefined>;
	/** Newest first. */
	listEntries: (
		round: Pick<RoundRecord, "chainId" | "market" | "roundId">,
		page: Page,
	) => Promise<EntryRecord[]>;
	/** All entries of a seller in one market, newest first, and how many copies other addresses bought. */
	listSellerEntries: (
		market: Pick<RoundRecord, "chainId" | "market">,
		seller: Hex,
		limit: number,
	) => Promise<(EntryRecord & { soldToOthers: number })[]>;
	getEntry: (
		chainId: number,
		market: Hex,
		entryId: bigint,
	) => Promise<EntryRecord | undefined>;
	/** The time in the chain up to which every event of the market is stored. Null before the first full reading. */
	getCaughtUpTo: (chainId: number, market: Hex) => Promise<number | null>;
};
