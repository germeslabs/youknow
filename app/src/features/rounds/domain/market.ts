import { SCORE_SCALE } from "@youknow/shared";
import type { RoundKind } from "./round";

type Hex = `0x${string}`;

/** One copy that somebody bought. */
export type MarketPurchase = {
	buyer: Hex;
	/** Block time in seconds since 1970. */
	time: number;
	/** What the buyer gets back, in USDC base units. Null until the result is final. */
	back: number | null;
};

export type MarketEntry = {
	entryId: string;
	seller: Hex;
	/** The price of a copy in USDC base units. */
	price: number;
	maxCopies: number;
	/** Whether the server can deliver the forecast. */
	envelopeReady: boolean;
	/** The chance that each coin rises, in basis points. Null until the forecast is public. */
	probs: number[] | null;
	/** The part of the price that the seller earns, negative when the seller pays. Null until it is final. */
	score: number | null;
	/** Oldest first. */
	purchases: MarketPurchase[];
};

export type MarketRound = {
	chainId: number;
	market: Hex;
	roundId: string;
	kind: RoundKind;
	start: number;
	end: number;
	isSettled: boolean;
	isVoided: boolean;
	assets: {
		symbol: string;
		/** In dollars, from the oracle. Null until the result is known. */
		startPrice: number | null;
		endPrice: number | null;
		up: boolean | null;
	}[];
	entries: MarketEntry[];
};

/** What the pages of the site show about the market. It holds only what is already public in the contract events. */
export type MarketSnapshot = {
	/** Seconds since 1970, by the clock of the server. */
	now: number;
	/** The time up to which all markets are complete. */
	asOf: number | null;
	/** Whether older rounds were left out. */
	isCut: boolean;
	/** Newest first. */
	rounds: MarketRound[];
	/** Our own wallets among the sellers and buyers, with their names. */
	testWallets: Record<Hex, string>;
};

/** What a buyer of a finished entry gets back when the refund is not in our events yet. */
export function refundOf(price: string, score: string): bigint {
	return BigInt(price) - (BigInt(price) * BigInt(score)) / SCORE_SCALE;
}
