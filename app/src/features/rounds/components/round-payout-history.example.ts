import type { ComponentProps } from "react";
import type { RoundPayoutHistory } from "./round-payout-history";

/**
 * An invented round for the UI kit and the tests. Two copies at 0.10 USDC brought back 0.15 each, a third purchase at
 * 0.10 brought back 0.06: 0.10 extra in 2 of 3, and one forecast behind both of the copies that paid.
 */
export const roundPayoutExample = {
	columns: [
		{
			id: "example-1",
			value: 0,
			valueText: "0.00",
			label: "10:00",
			name: "Round that ended at 10:00: 0.00 USDC extra",
		},
		{
			id: "example-2",
			value: 0.1,
			valueText: "+0.10",
			label: "10:10",
			name: "Round that ended at 10:10: 0.10 USDC extra",
		},
	],
	value: "example-2",
	endTime: "10:10",
	paidExtra: 2,
	bought: "3 forecasts",
	highlights: [
		{
			id: "example-forecast",
			link: { href: "#example-forecast" },
			seller: "Bull",
			back: "0.15",
			price: "0.10",
		},
	],
} satisfies Omit<ComponentProps<typeof RoundPayoutHistory>, "onValueChange">;
