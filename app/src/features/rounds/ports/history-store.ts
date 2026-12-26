import type {
	AccountRecord,
	MarketStats,
	TradeRecord,
} from "../domain/history";
import type { RoundRecord } from "../domain/round";
import type { Page } from "./round-store";

type Market = Pick<RoundRecord, "chainId" | "market">;

/** What happened in the markets, from the events that the worker stored. Lists are newest first. */
export type HistoryStore = {
	/** Undefined for a round that is not stored. `asOf` is about its market. */
	readTrades: (
		round: Market & { roundId: bigint },
		page: Page,
	) => Promise<{ asOf: number | null; trades: TradeRecord[] } | undefined>;
	/** `page` is about the deals. At most `maxHistory` past entries and as many purchases are read in each market. */
	readAccount: (
		markets: readonly Market[],
		account: `0x${string}`,
		page: Page,
		maxHistory: number,
	) => Promise<AccountRecord>;
	getStats: (
		markets: readonly Market[],
		testWallets: readonly string[],
	) => Promise<MarketStats>;
};
