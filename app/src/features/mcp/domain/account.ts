import { type AssetForecast, assetName, describeForecast } from "./forecast";
import { formatReference } from "./market";
import { formatResult, formatUsdc } from "./money";
import {
	benchmarkName,
	describeSellerStats,
	type EntryData,
	type RoundData,
	type SellerStatsData,
	SHORT_HISTORY,
	toPercent,
} from "./round";

type Hex = `0x${string}`;

export type AssetStatsData = {
	feedId: Hex;
	forecasts: number;
	calls: number;
	higherCalls: number;
	accuracy: number | null;
	confidence: number | null;
	avgScore: string;
};

type PurchasesData = {
	purchases: number;
	spent: string;
	closedPurchases: number;
	compensatedPurchases: number;
	averageCost: string | null;
	result: string;
};

/** Amounts are USDC base units. */
export type AccountData = {
	address: Hex;
	testWallet: string | null;
	totals: {
		seller: {
			entries: number;
			copiesSold: number;
			closedEntries: number;
			result: string;
		};
		buyer: PurchasesData & { compensation: string; sellers: number };
	};
	sellerStats: readonly (SellerStatsData & {
		kind: string;
		assets: readonly AssetStatsData[];
	})[];
	boughtStats: readonly { kind: string; assets: readonly AssetStatsData[] }[];
	boughtFrom: readonly (PurchasesData & {
		seller: Hex;
		testWallet: string | null;
	})[];
	deals: readonly {
		side: "sold" | "bought";
		time: number;
		result: string | null;
		round: RoundData;
		entry: Omit<EntryData, "sellerStats">;
	}[];
};

function describeAsset({ feedId, avgScore, ...stats }: AssetStatsData) {
	return {
		asset: assetName(feedId),
		forecasts: stats.forecasts,
		calls: stats.calls,
		higherCalls: stats.higherCalls,
		accuracy: stats.accuracy,
		confidence: stats.confidence,
		avgScorePercent: toPercent(avgScore),
	};
}

function describePurchases(purchases: PurchasesData) {
	return {
		purchases: purchases.purchases,
		spent: purchases.spent,
		closedPurchases: purchases.closedPurchases,
		compensatedPurchases: purchases.compensatedPurchases,
		averageCost: purchases.averageCost,
		result: purchases.result,
	};
}

function describeDeal({
	side,
	time,
	result,
	round,
	entry,
}: AccountData["deals"][number]) {
	const forecast: AssetForecast[] | null =
		entry.probs &&
		describeForecast(
			round.assets.map(({ feedId }) => feedId),
			entry.probs,
		);
	return {
		side,
		time,
		round: formatReference({ ...round, id: BigInt(round.roundId) }),
		kind: round.kind,
		phase: round.phase,
		benchmark: benchmarkName(round.benchmark),
		entry: formatReference({ ...entry, id: BigInt(entry.entryId) }),
		seller: entry.seller,
		testWallet: entry.testWallet,
		price: entry.price,
		copiesSold: entry.sold,
		state: entry.state,
		forecast:
			forecast?.map(({ asset, probability }, index) => ({
				asset,
				probability,
				endedHigher: round.assets[index]?.up ?? null,
			})) ?? null,
		scorePercent: entry.score === null ? null : toPercent(entry.score),
		result,
	};
}

export function describeAccount(account: AccountData) {
	const { seller, buyer } = account.totals;
	return {
		address: account.address,
		testWallet: account.testWallet,
		sold: {
			entries: seller.entries,
			copiesSold: seller.copiesSold,
			closedEntries: seller.closedEntries,
			result: seller.result,
		},
		bought: {
			...describePurchases(buyer),
			compensation: buyer.compensation,
			sellers: buyer.sellers,
		},
		sellerStats: account.sellerStats.map((stats) => ({
			kind: stats.kind,
			...describeSellerStats(stats),
			assets: stats.assets.map(describeAsset),
		})),
		boughtStats: account.boughtStats.map(({ kind, assets }) => ({
			kind,
			assets: assets.map(describeAsset),
		})),
		boughtFrom: account.boughtFrom.map((from) => ({
			seller: from.seller,
			testWallet: from.testWallet,
			...describePurchases(from),
		})),
		deals: account.deals.map(describeDeal),
	};
}

/** The account in words, with what the numbers alone do not say. */
export function summarizeAccount({
	testWallet,
	totals: { seller, buyer },
	sellerStats,
	deals,
}: AccountData): string {
	const isShort = sellerStats.some(
		({ rounds, calls }) => Math.min(rounds, calls) < SHORT_HISTORY,
	);
	const pending = deals.filter(
		({ round, entry }) => round.phase === "closed" && entry.state === "sealed",
	).length;
	return [
		testWallet &&
			"This is one of our own test wallets, and a script makes its trades.",
		seller.entries === 0 &&
			buyer.purchases === 0 &&
			"We know no trades of this address.",
		seller.entries > 0 &&
			`Sold: entries ${seller.entries}, copies ${seller.copiesSold}, result ${formatResult(BigInt(seller.result))} in ${seller.closedEntries} closed entries.`,
		buyer.purchases > 0 &&
			`Bought: ${buyer.purchases} for ${formatUsdc(BigInt(buyer.spent))}. Of ${buyer.closedPurchases} closed purchases ${buyer.compensatedPurchases} paid back more than their price, result ${formatResult(BigInt(buyer.result))}.`,
		seller.entries > 0 &&
			sellerStats.length === 0 &&
			"As a seller it has no history that counts yet, which is not 0%.",
		isShort &&
			`As a seller it has fewer than ${SHORT_HISTORY} rounds or calls in some kind of rounds, which proves little.`,
		pending > 0 &&
			`The outcome of ${pending} deals here is pending: the reveal deadline has passed, but our data does not reach it yet. Ask again in a minute.`,
	]
		.filter(Boolean)
		.join(" ");
}
