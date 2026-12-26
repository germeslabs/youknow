import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { exactAmount, resultAmounts } from "../domain/amounts";
import { MarketRow, RowFact } from "./market-row";
import { RoundCountdown } from "./round-countdown";

export type DealOutcome =
	/** Only calls that had a side. */
	{ calls: number; right: number } | "never-opened" | "cancelled";

export type DealState =
	| { kind: "waiting"; opensAt: number }
	| { kind: "running"; endsAt: number }
	| { kind: "counting" }
	| {
			kind: "finished";
			outcome: DealOutcome;
			/** The price of a copy, or the deposit of a seller. */
			paid: bigint;
			back: bigint;
	  };

function outcomeName(outcome: DealOutcome): string {
	if (outcome === "never-opened") return "Never opened";
	if (outcome === "cancelled") return "Cancelled, no price";
	return outcome.calls === 0
		? "No opinion"
		: `${outcome.right} of ${outcome.calls} right`;
}

function End({ value, children }: { value: ReactNode; children: ReactNode }) {
	return (
		<>
			<strong className="block text-[17px] font-semibold">{value}</strong>
			<span className="text-sm text-ink-soft">{children}</span>
		</>
	);
}

function DealEnd({
	state,
	isDeposit,
}: {
	state: DealState;
	isDeposit: boolean;
}) {
	switch (state.kind) {
		case "waiting":
			return (
				<End value={<RoundCountdown until={state.opensAt} />}>
					until it opens
				</End>
			);
		case "running":
			return (
				<End value={<RoundCountdown until={state.endsAt} />}>
					until the round ends
				</End>
			);
		case "counting":
			return <End value="Counting">the result comes soon</End>;
		case "finished": {
			const { back, result, sign } = resultAmounts(state.paid, state.back);
			return (
				<End
					value={
						<span
							className={cn(sign > 0 && "text-good", sign < 0 && "text-bad")}
						>
							{result} USDC
						</span>
					}
				>
					{back} back of {exactAmount(state.paid)}
					{isDeposit ? " deposit" : null}
				</End>
			);
		}
	}
}

/** One deal: in a finished round, on the page of a seller or in "My deals". */
export function DealRow({
	avatar,
	title,
	coins,
	detail,
	state,
	isDeposit = false,
	href,
}: {
	avatar?: ReactNode;
	/** The seller, or the round where the seller is already known. */
	title: ReactNode;
	/** The coins of the round. Every row names them. */
	coins: ReactNode;
	/** What else tells the deal apart, such as the time of the round. */
	detail?: ReactNode;
	state: DealState;
	/** The own forecast of a seller: what was paid is the deposit. */
	isDeposit?: boolean;
	href: string;
}) {
	return (
		<MarketRow
			avatar={avatar}
			href={href}
			title={title}
			description={
				<>
					{coins}
					{detail ? <>, {detail}</> : null}
				</>
			}
			facts={
				state.kind === "finished" ? (
					<RowFact
						value={outcomeName(state.outcome)}
						className="md:w-[170px]"
					/>
				) : null
			}
			end={<DealEnd state={state} isDeposit={isDeposit} />}
		/>
	);
}
