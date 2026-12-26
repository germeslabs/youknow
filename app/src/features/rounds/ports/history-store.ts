import type {
	AccountTotals,
	DealRecord,
	MarketStats,
	TradeRecord,
} from "../domain/history";
import type { RoundRecord } from "../domain/round";
import type { Page } from "./round-store";

type Market = Pick<RoundRecord, "chainId" | "market">;

/** What happened in the markets, from the events that the worker stored. Lists are newest first. */
export type HistoryStore = {
	listTrades: (
		round: Pick<RoundRecord, "chainId" | "market" | "roundId">,
		page: Page,
	) => Promise<TradeRecord[]>;
	/** Entries and purchases of an account in one market. */
	listDeals: (
		market: Market,
		account: `0x${string}`,
		page: Page,
	) => Promise<DealRecord[]>;
	getTotals: (market: Market, account: `0x${string}`) => Promise<AccountTotals>;
	getStats: (
		markets: readonly Market[],
		testWallets: readonly string[],
	) => Promise<MarketStats>;
};
