import type { ComponentProps } from "react";
import { Badge } from "@/components/ui/badge";

const statuses = {
	onSale: ["On sale", "mint"],
	soldOut: ["All copies sold", "neutral"],
	salesClosed: ["Sales closed", "neutral"],
	bought: ["You bought it", "mint"],
	ready: ["Ready to open", "good"],
	open: ["Open", "mint"],
	counting: ["Counting", "sand"],
	noPrice: ["No end price yet", "sand"],
	finished: ["Finished", "neutral"],
	neverOpened: ["Never opened", "coral"],
	cancelled: ["Cancelled", "neutral"],
} as const satisfies Record<
	string,
	readonly [string, ComponentProps<typeof Badge>["tone"]]
>;

export type ForecastStatusName = keyof typeof statuses;

/** Where a forecast is in its life, in two or three words. */
export function ForecastStatus({ status }: { status: ForecastStatusName }) {
	const [label, tone] = statuses[status];
	return <Badge tone={tone}>{label}</Badge>;
}
