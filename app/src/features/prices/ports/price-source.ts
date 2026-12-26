/** Prices of one coin in dollars, one for each second from `from`, at most up to `to`. A short answer is not an error. */
export type LoadSecondPrices = (
	symbol: string,
	from: number,
	to: number,
) => Promise<number[]>;
