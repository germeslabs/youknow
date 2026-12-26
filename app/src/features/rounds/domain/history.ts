import type { Entry, EntryRecord, Position, Round, RoundRecord } from "./round";
import type { SellerEntryRecord } from "./seller-stats";

type Hex = `0x${string}`;

/** One movement of money in a round. Forecasts are not here: they are in the entries. */
export type TradeRecord = {
	kind: "sale" | "purchase" | "refund" | "payout";
	entryId: string;
	/** The seller of a sale or a payout, the buyer of a purchase or a refund. */
	account: Hex;
	/** USDC base units: the deposit of a sale, the price of a purchase, or what was paid out. */
	amount: string;
	/** Block time in seconds since 1970. */
	time: number;
	txHash: Hex;
	position: Position;
};

export type Trade = Omit<TradeRecord, "position"> & {
	/** The name of one of our test wallets, whose forecasts are made by a script. */
	testWallet: string | null;
};

/** An entry that an account made, or a copy that it bought. */
export type DealRecord = {
	side: "sold" | "bought";
	chainId: number;
	market: Hex;
	roundId: string;
	entryId: string;
	time: number;
	txHash: Hex;
	position: Position;
	/** What came back minus what went in, in USDC base units. Null until it is final in our data. */
	result: string | null;
	/** The transaction that paid. A seller who did not reveal has a final result before it, and maybe never gets one. */
	paidTx: Hex | null;
};

export type Deal = Pick<
	DealRecord,
	"side" | "time" | "txHash" | "result" | "paidTx"
> & {
	round: Round;
	/** `testWallet` is about the seller of the entry. */
	entry: Entry & { testWallet: string | null };
};

/** Amounts are USDC base units. `result` is about the closed deals only: the money of the others is still in the market. */
export type SellerTotals = {
	entries: number;
	copiesSold: number;
	closedEntries: number;
	result: string;
};

/** Amounts and `result` as in `SellerTotals`. */
export type PurchaseTotals = {
	purchases: number;
	spent: string;
	closedPurchases: number;
	/** Closed purchases that paid back more than their price. */
	compensatedPurchases: number;
	refunded: string;
	/** The part of `refunded` above the prices: paid by sellers who were wrong or did not reveal. */
	compensation: string;
	result: string;
};

/** What a closed purchase cost after the refund, on average. Negative when the buyers got back more than they paid. */
export function averageCost({
	closedPurchases,
	result,
}: Pick<PurchaseTotals, "closedPurchases" | "result">): string | null {
	if (closedPurchases === 0) return null;
	return String(-BigInt(result) / BigInt(closedPurchases));
}

export type AccountTotals = {
	seller: SellerTotals;
	buyer: PurchaseTotals & {
		averageCost: string | null;
		/** How many sellers the account bought from. */
		sellers: number;
	};
};

/** What an account bought from one seller. */
export type SellerPurchases = PurchaseTotals & {
	seller: Hex;
	testWallet: string | null;
	averageCost: string | null;
};

/** Everything about one account from one state of the database, so that its parts agree with each other. */
export type AccountRecord = {
	/** The time up to which all markets are complete. */
	asOf: number | null;
	/** One for each market. */
	sold: SellerTotals[];
	/** One for each market and each seller in it. The seller is null when we do not have the event of the entry. */
	bought: (PurchaseTotals & { seller: Hex | null })[];
	deals: (DealRecord & {
		round: RoundRecord;
		entry: EntryRecord;
		/** Whether the server can deliver the forecast. */
		envelopeReady: boolean;
		/** The time up to which the market of the deal is complete. */
		asOf: number | null;
	})[];
	/** The newest entries as a seller. `asOf` is about the market of the entry. */
	past: {
		record: SellerEntryRecord;
		round: RoundRecord;
		asOf: number | null;
	}[];
	/** The newest purchases, without those whose entry or round we do not have. `asOf` as in `past`. */
	pastPurchases: {
		record: EntryRecord;
		round: RoundRecord;
		asOf: number | null;
	}[];
};

type Placed = { position: Position };

export const newestFirst = (one: Placed, other: Placed) =>
	other.position.block - one.position.block ||
	other.position.logIndex - one.position.logIndex;

type Activity = {
	entries: number;
	sellers: number;
	purchases: number;
	buyers: number;
	/** The prices of all purchases, before refunds. */
	volume: string;
	closedPurchases: number;
	compensatedPurchases: number;
	averageCost: string | null;
	compensation: string;
};

export type MarketStats = {
	/** The time up to which all markets are complete. */
	asOf: number | null;
	rounds: number;
	settledRounds: number;
	all: Activity;
	/** Without entries of our test wallets and without purchases where one of them is on either side. */
	withoutTestWallets: Activity;
};
