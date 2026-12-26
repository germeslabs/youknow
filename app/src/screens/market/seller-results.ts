import type { SellerRecord } from "#/features/rounds";
import { amount } from "./format";
import { type Account, callsOf, isGain, pastOf, totalsOf } from "./model";

/** Fewer calls say nothing about a seller: a coin does as well by chance. */
export const MIN_CALLS = 30;

type Calls = Pick<Account, "calls" | "share">;

/** Exactly half of the calls right is what a coin flip gives. */
export const beatsCoinFlip = ({ share }: Pick<Calls, "share">) => share > 50;

/** The sellers with enough calls, the most often right first, and those it is too early to judge. */
export function rankSellers<Seller extends Calls>(sellers: readonly Seller[]) {
	return {
		ranked: sellers
			.filter(({ calls }) => calls >= MIN_CALLS)
			.sort((one, other) => other.share - one.share || other.calls - one.calls),
		early: sellers.filter(({ calls }) => calls < MIN_CALLS),
	};
}

/** The finished rounds in which the seller took a side, oldest first. */
export const roundsOf = (seller: Account) =>
	pastOf(seller).flatMap((entry) => {
		const calls = callsOf(entry).filter((right) => right !== null);
		if (calls.length === 0) return [];
		const { start, end } = entry.round;
		return {
			start,
			end,
			calls: calls.length,
			rightCalls: calls.filter(Boolean).length,
		};
	});

/** The one record that the card of a seller and the card of a forecast show. */
export const recordOf = (
	seller: Account,
	clockOf: (time: number) => string,
): SellerRecord => ({
	name: seller.name,
	calls: seller.calls,
	rightCalls: seller.rightCalls,
	rounds: roundsOf(seller).map((round) => ({
		...round,
		start: clockOf(round.start),
		end: clockOf(round.end),
	})),
});

/** What the buyers gained the seller lost, and the other way round. */
export function resultOf({ sold }: Pick<Account, "sold">) {
	const earned = -totalsOf(sold).gain;
	const kind = isGain(earned) ? "earned" : isGain(-earned) ? "lost" : "even";
	return { kind, amount: amount(Math.abs(earned)) } as const;
}
