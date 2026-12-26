import NextLink from "next/link";
import { type ReactNode, useId } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { exactAmount } from "../domain/amounts";
import type { SellerRecord } from "../domain/records";
import { MarketRow, RowFact, rowLink } from "./market-row";
import { RecordFacts } from "./record-facts";

/** `paused` means that the data is too old to sell from it. */
export type ForecastStatus =
	"sale" | "bought" | "sold-out" | "closed" | "paused" | "sealed" | "ready";

const statusNames: Record<Exclude<ForecastStatus, "sale">, string> = {
	bought: "Bought",
	"sold-out": "Sold out",
	closed: "Sales closed",
	paused: "Can’t buy now",
	sealed: "Sealed",
	ready: "Ready to open",
};

/** One forecast on sale or running. It is sealed, so there is no property for what it says. */
export function ForecastRow({
	avatar,
	seller,
	coins,
	price,
	copies,
	status,
	record,
	href,
}: {
	avatar: ReactNode;
	seller: ReactNode;
	/** The coins of the round. Every row names them. */
	coins: ReactNode;
	/** In the units of USDC. */
	price: bigint;
	/** Leave out when sales are over. */
	copies?: { left: number; total: number };
	status: ForecastStatus;
	/** Only from real results. */
	record?: SellerRecord;
	href: string;
}) {
	const id = useId();
	const amount = `${exactAmount(price)} USDC`;
	const link = {
		href,
		"aria-labelledby": `${id}-action ${id}-seller ${id}-coins`,
		className: rowLink,
	};
	return (
		<MarketRow
			avatar={avatar}
			title={<span id={`${id}-seller`}>{seller}</span>}
			description={<span id={`${id}-coins`}>{coins}</span>}
			facts={
				<>
					{record ? <RecordFacts record={record} /> : null}
					{copies ? (
						<RowFact value={`${copies.left} left`}>
							<span className="max-md:sr-only">of {copies.total}</span>
						</RowFact>
					) : null}
				</>
			}
			end={
				status === "sale" ? (
					// The link covers the row. A button that moves or gets a position of its own would pull that cover
					// back to its own size, and a press next to it would be lost.
					<Button
						asChild
						size="sm"
						className="py-1 max-md:px-2.5 focus-visible:static active:not-disabled:translate-none"
					>
						<NextLink {...link}>
							<span id={`${id}-action`}>
								<span className="sr-only">See the forecast for </span>
								{amount}
							</span>
						</NextLink>
					</Button>
				) : (
					<NextLink {...link}>
						<span
							id={`${id}-action`}
							className="grid justify-items-end gap-0.5"
						>
							<Badge tone={status === "ready" ? "mint" : "neutral"}>
								{statusNames[status]}
							</Badge>{" "}
							<span className="text-sm text-ink-soft">{amount}</span>
						</span>
					</NextLink>
				)
			}
		/>
	);
}
