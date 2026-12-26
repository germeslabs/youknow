import { z } from "zod";
import { unavailable } from "#/core/errors/app-error";
import type { LoadSecondPrices } from "../ports/price-source";

/** Public market data without a key. */
const URL_BASE = "https://data-api.binance.vision/api/v3/klines";
const TIMEOUT_MS = 5_000;
/** The most candles in one answer. */
const LIMIT = 1000;

/** A candle: its start in milliseconds, then the opening, highest, lowest and closing price. */
const answerSchema = z.array(
	z
		.tuple([z.int(), z.string(), z.string(), z.string(), z.string()])
		.rest(z.unknown()),
);

/**
 * Only for the drawing on the page: the contract takes its prices from Pyth, whose server wants a key that the site does
 * not have. So the site says where these prices come from.
 */
export function createBinancePrices(
	request: typeof fetch = fetch,
): LoadSecondPrices {
	return async (symbol, from, to) => {
		const url = new URL(URL_BASE);
		url.search = new URLSearchParams({
			symbol: `${symbol}USDT`,
			interval: "1s",
			startTime: String(from * 1000),
			endTime: String(to * 1000),
			limit: String(LIMIT),
		}).toString();
		try {
			const response = await request(url, {
				cache: "no-store",
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (!response.ok) throw new Error(`Status ${response.status}`);
			const candles = answerSchema.parse(await response.json());
			return candles.map(([, , , , close]) => Number(close));
		} catch {
			throw unavailable(
				"The prices of the coins do not load now",
				"prices.unavailable",
			);
		}
	};
}
