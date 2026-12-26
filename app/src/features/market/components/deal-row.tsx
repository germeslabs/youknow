import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { exactAmount, resultAmounts } from "../domain/amounts";
import { MarketRow, RowFact } from "./market-row";

export type DealOutcome =
	/** Only calls that had a side. */
	{ calls: number; right: number } | "never-opened" | "cancelled";

function outcomeName(outcome: DealOutcome): string {
	if (outcome === "never-opened") return "Never opened";
	if (outcome === "cancelled") return "Cancelled, no price";
	return outcome.calls === 0
		? "No opinion"
		: `${outcome.right} of ${outcome.calls} right`;
}

/** What one copy of a finished forecast brought: in a round, or on the page of a seller. */
export function DealRow({
	avatar,
	title,
	coins,
	outcome,
	paid,
	back,
	href,
}: {
	avatar?: ReactNode;
	/** The seller, or the round where the seller is already known. */
	title: ReactNode;
	/** The coins of the round. Every row names them. */
	coins: ReactNode;
	outcome: DealOutcome;
	/** The price of a copy, and what came back to its buyer, in the units of USDC. */
	paid: bigint;
	back: bigint;
	href: string;
}) {
	const shown = resultAmounts(paid, back);
	return (
		<MarketRow
			avatar={avatar}
			href={href}
			title={title}
			description={coins}
			facts={<RowFact value={outcomeName(outcome)} className="md:w-[170px]" />}
			end={
				<>
					<strong
						className={cn(
							"block text-[17px] font-semibold",
							shown.sign > 0 && "text-good",
							shown.sign < 0 && "text-bad",
						)}
					>
						{shown.result} USDC
					</strong>
					<span className="text-sm text-ink-soft">
						{shown.back} back of {exactAmount(paid)}
					</span>
				</>
			}
		/>
	);
}
