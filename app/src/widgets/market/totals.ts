import { exactAmount, resultAmounts } from "#/features/market";

/** Sum unrounded units, then use the same rounding as the deal rows. */
export function totals(
	finished: readonly { paid: bigint; back: bigint }[],
	active: readonly { held?: bigint }[] = [],
) {
	const paid = finished.reduce((sum, item) => sum + item.paid, 0n);
	const got = finished.reduce((sum, item) => sum + item.back, 0n);
	const { back, result, sign } = resultAmounts(paid, got);
	return {
		paid: exactAmount(paid),
		back,
		result: result.replace(/^[+−]/, ""),
		sign,
		held: active.some((item) => item.held === undefined)
			? "Unknown"
			: exactAmount(active.reduce((sum, item) => sum + (item.held ?? 0n), 0n)),
	};
}
