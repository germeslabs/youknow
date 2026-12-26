/** One USDC in the units of the contract. */
export const USDC_UNIT = 1_000_000n;
const CENT = 10_000n;

/** Every digit that matters, and at least two after the point: 5000000 is "5.00", 1234567 is "1.234567". */
export function exactAmount(units: bigint): string {
	const digits = String(units < 0n ? -units : units).padStart(7, "0");
	const cents = digits.slice(-6).replace(/0+$/, "").padEnd(2, "0");
	return `${units < 0n ? "−" : ""}${digits.slice(0, -6)}.${cents}`;
}

/** To the nearest cent. An amount below a cent stays exact, so that it never reads as nothing. */
function toCents(units: bigint): bigint {
	const amount = units < 0n ? -units : units;
	if (amount < CENT) return units;
	const cents = ((amount + CENT / 2n) / CENT) * CENT;
	return units < 0n ? -cents : cents;
}

/** What came back and what it means. The result and its sign come from the exact amounts. Only the text is rounded. */
export function resultAmounts(paid: bigint, back: bigint) {
	const result = back - paid;
	return {
		back: exactAmount(toCents(back)),
		result: `${result > 0n ? "+" : ""}${exactAmount(toCents(result))}`,
		sign: result > 0n ? 1 : result < 0n ? -1 : 0,
	};
}
