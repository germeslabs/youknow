import type { ComponentProps } from "react";
import type { PurchaseHistory } from "./purchase-history";

/**
 * An invented buyer for the UI kit and the tests: 0.10 USDC paid twice, 0.15 and then 0.06 came back, and a third
 * purchase waits for its result.
 */
export const purchaseHistoryExample = {
	items: [
		{
			id: "example-2",
			time: "10:08",
			seller: "Bear",
			price: "0.10",
			back: "0.06",
			isExtra: false,
		},
		{
			id: "example-1",
			time: "09:58",
			seller: "Bull",
			price: "0.10",
			back: "0.15",
			isExtra: true,
		},
	],
	waiting: 1,
} satisfies ComponentProps<typeof PurchaseHistory>;
