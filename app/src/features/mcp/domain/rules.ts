import {
	assetScore,
	COLLATERAL_DEN,
	COLLATERAL_NUM,
	COMMIT_NONCE_TAG,
	MAX_PROBABILITY,
	MIN_PROBABILITY,
	MIN_SALE_PRICE,
	PRICE_STEP,
	SCORE_SCALE,
	UNREVEALED_SCORE,
} from "@youknow/shared";
import { formatUsdc, largestRefunds } from "./money";

export type MarketRules = {
	summary: string;
	round: string[];
	seller: string[];
	buyer: string[];
	trust: string[];
	/** Shares of the price for one asset. */
	scores: { stated: string; cameTrue: string; didNot: string }[];
	example: string;
	limits: {
		minProbability: number;
		maxProbability: number;
		collateralPerCopy: string;
		unrevealedScore: string;
	};
};

/** `10` becomes "10.00". */
function usdc(amount: number): string {
	return amount.toFixed(2);
}

function shareOf(score: bigint): number {
	return Number(score) / Number(SCORE_SCALE);
}

function percent(score: bigint): string {
	const value = Number((shareOf(score) * 100).toFixed(1));
	return `${value > 0 ? "+" : ""}${value}%`;
}

/** The rules an agent needs before it trades. Every number comes from the constants of the contract. */
export function describeMarketRules(): MarketRules {
	const min = MIN_PROBABILITY / 100;
	const max = MAX_PROBABILITY / 100;
	const collateral = Number(COLLATERAL_NUM) / Number(COLLATERAL_DEN);
	const unrevealed = -shareOf(UNREVEALED_SCORE);
	const best = shareOf(assetScore(MAX_PROBABILITY, true));
	const worst = -shareOf(assetScore(MAX_PROBABILITY, false));
	const price = 10;
	const smallestMiss = largestRefunds(PRICE_STEP).afterMiss - PRICE_STEP;

	return {
		summary:
			"Sellers publish sealed price forecasts, buyers pay in USDC. A seller who was confidently wrong pays the buyer back with compensation. Base Sepolia, test money.",
		round: [
			"A round asks one question for each asset: will its price in US dollars at the end be higher than at the start? An equal price counts as not higher.",
			"If a round names a benchmark other than USD, the question is whether the asset does better than that benchmark, not whether its price in dollars rises.",
			`A forecast is one probability of "higher" for each asset, in basis points: 6200 is 62%. It must be between ${min}% and ${max}%. Below 50% means "more likely not higher".`,
			"Forecasts are committed and bought only before the round starts. Buyers can open a forecast once it has started.",
			"After the end the round is settled with Pyth prices, the forecasts are revealed and the money is paid out without a request.",
			"If nobody settles a round in time, for example because a price is missing, it is voided: nobody earns or loses, buyers get the price back and sellers the deposit.",
			"The score of a forecast is the mean over the assets, so a miss on one asset can be covered by a hit on another.",
		],
		seller: [
			"Committing is free. You choose the price of one copy and the number of copies.",
			`You deposit ${collateral} of the price for each copy. It is locked until the round is settled or voided.`,
			"If the score is above zero, you earn that share of the price for each sold copy, and your deposit comes back.",
			`If the score is below zero, you earn nothing and pay that share of the price to each buyer from your deposit, at most ${worst} of the price per sold copy before rounding. prepare_commit shows the most your own forecast can lose.`,
			`Amounts are rounded by less than 0.000001 USDC per copy, always in favour of the buyer. A copy costs at least ${formatUsdc(MIN_SALE_PRICE)} here, so that this stays far below what a good forecast earns.`,
			`A forecast that is not revealed in time costs ${unrevealed} of the price per sold copy. The server reveals it for you if it has it. Keep your own copy of the forecast and the salt.`,
			"You have one entry in a round. It cannot be changed or cancelled.",
			"A forecast between 45% and 55% counts as no firm opinion and is marked. On average it earns almost nothing, but one result still moves money: see 55% in the scores. Only 50% always scores zero.",
		],
		buyer: [
			"The price is the most you can pay. You get back the part that the forecast did not earn.",
			`If the score is below zero, you get the whole price back and a compensation of up to ${worst} of the price before rounding. If the forecast was not revealed in time, the compensation is ${unrevealed} of the price.`,
			`Amounts are rounded by less than 0.000001 USDC per copy, always in your favour. An entry made directly in the contract can cost less than the ${formatUsdc(MIN_SALE_PRICE)} minimum for selling here. At the smallest price of the contract, ${PRICE_STEP} base units or ${formatUsdc(PRICE_STEP)}, the largest compensation after a miss is ${smallestMiss} units, ${Number(smallestMiss) / Number(PRICE_STEP)} of the price. It is never more than that share.`,
			"A forecast is an opinion about probabilities. A right one can still lose you money in your own trade.",
			"You can buy one copy of an entry. You do not see the forecast before the round starts.",
			"get_round shows the past results of each seller. A short history proves little: a lucky seller looks like a good one, and anyone can make many wallets and keep the lucky one.",
		],
		trust: [
			"The server cannot take more than you signed or send it anywhere but the market contract. A buyer's signature does not name the entry yet, so a buyer trusts the server to buy the entry they asked for.",
			`Before you sign a purchase, check that its nonce does not start with ${COMMIT_NONCE_TAG}. Such a payment is for selling a forecast, not for buying one: do not sign it.`,
			"A seller's signature is bound to the forecast, the price and the collateral through its nonce. This protects you only if you check the nonce before you sign: prepare_commit tells you how.",
			"The server sees forecasts before the round starts. If it fails to deliver one you bought, there is no compensation for that.",
			"Sign with an ordinary key or a smart wallet with a permanent owner key. Wallets whose signatures expire, such as session keys, are not supported: a payment that goes wrong might never be returned to them.",
			"youknow never needs your private key or seed phrase. Sign with your own wallet and never send a key to any tool.",
		],
		scores: [5000, 5500, 6000, 7000, 8000].map((probability) => ({
			stated: `${probability / 100}%`,
			cameTrue: percent(assetScore(probability, true)),
			didNot: percent(assetScore(probability, false)),
		})),
		example: `One asset, price ${price} USDC, stated ${max}%. If it comes true, the seller earns ${usdc(price * best)} and the buyer gets ${usdc(price - price * best)} back. If not, the buyer gets ${usdc(price + price * worst)}: the ${price} paid and ${usdc(price * worst)} from the seller's deposit.`,
		limits: {
			minProbability: MIN_PROBABILITY,
			maxProbability: MAX_PROBABILITY,
			collateralPerCopy: `${collateral} of the price`,
			unrevealedScore: percent(UNREVEALED_SCORE),
		},
	};
}
