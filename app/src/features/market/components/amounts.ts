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
	return units < CENT ? units : ((units + CENT / 2n) / CENT) * CENT;
}

/**
 * What came back and what it means, ready to stand next to each other. The result comes from the rounded amount,
 * so that the three figures of a row always add up.
 */
export function resultAmounts(paid: bigint, back: bigint) {
	const shown = toCents(back);
	const result = shown - paid;
	return {
		back: exactAmount(shown),
		result: `${result > 0n ? "+" : ""}${exactAmount(result)}`,
		sign: result > 0n ? 1 : result < 0n ? -1 : 0,
	};
}
