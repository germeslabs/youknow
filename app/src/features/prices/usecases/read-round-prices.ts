import type { IClock } from "#/core/ports/clock";
import { type PriceSeries, toSeries } from "../domain/series";
import type { LoadSecondPrices } from "../ports/price-source";

export type RoundTimes = {
	symbols: readonly string[];
	start: number;
	end: number;
};

export type ReadPricesDeps = {
	loadRound: (id: {
		chainId: number;
		market: `0x${string}`;
		roundId: bigint;
	}) => Promise<RoundTimes>;
	loadPrices: LoadSecondPrices;
	clock: IClock;
};

/** Prices of the round that is on the first screen, and of a few that were there before. */
const MAX_KNOWN = 8;
const KEEP_MS = 2_000;
/** The most prices that the source gives at once. A longer answer means that there may be more. */
const PAGE = 1000;

type Known = RoundTimes & {
	bySecond: Record<string, number[]>;
	askedAt: number;
	asked: Promise<void>;
};

/**
 * The prices of the coins of a round from its start until now. All visitors share one copy, which asks the source only
 * for the seconds that it does not have.
 */
export function createPriceReader({
	loadRound,
	loadPrices,
	clock,
}: ReadPricesDeps): (
	id: Parameters<ReadPricesDeps["loadRound"]>[0],
) => Promise<PriceSeries> {
	const rounds = new Map<string, Known>();

	async function loadRest({ bySecond, start, end }: Known, now: number) {
		await Promise.all(
			Object.entries(bySecond).map(async ([symbol, prices]) => {
				for (;;) {
					const from = start + prices.length;
					if (from > Math.min(end, now)) return;
					const next = await loadPrices(symbol, from, end);
					prices.push(...next);
					if (next.length < PAGE) return;
				}
			}),
		);
	}

	return async (id) => {
		const key = `${id.chainId}/${id.market}/${id.roundId}`;
		let round = rounds.get(key);
		if (!round) {
			const times = await loadRound(id);
			round = rounds.get(key) ?? {
				...times,
				bySecond: Object.fromEntries(
					times.symbols.map((symbol) => [symbol, []]),
				),
				askedAt: 0,
				asked: Promise.resolve(),
			};
			rounds.set(key, round);
			const oldest = rounds.keys().next().value;
			if (rounds.size > MAX_KNOWN && oldest) rounds.delete(oldest);
		}
		const now = clock.now().getTime();
		if (now - round.askedAt >= KEEP_MS) {
			const known = round;
			known.askedAt = now;
			// One after another: two answers for the same seconds would be added twice.
			known.asked = known.asked
				.catch(() => undefined)
				.then(() => loadRest(known, Math.floor(now / 1000)));
		}
		await round.asked;
		return toSeries(round.bySecond, round.end - round.start);
	};
}
