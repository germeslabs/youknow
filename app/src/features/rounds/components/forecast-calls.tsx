import { cn } from "@/lib/utils";

/** What the seller said about each coin and whether it was right. Only for a forecast that is public. */
export function ForecastCalls({
	calls,
	verdict,
}: {
	calls: readonly {
		symbol: string;
		/** The chance that the coin rises, in percent. */
		chance: number;
		/** Null when the seller took no side. */
		isRight: boolean | null;
	}[];
	/** All the calls in one sentence. */
	verdict: string;
}) {
	return (
		<>
			<ul className="grid grid-cols-3 gap-2">
				{calls.map(({ symbol, chance, isRight }) => (
					<li
						key={symbol}
						className={cn(
							"grid gap-0.5 rounded-[8px] p-2.5 text-[14px] md:px-3.5 md:py-3",
							isRight ? "bg-paper-mint" : "bg-[#eceef3]",
						)}
					>
						<b className="font-heading font-medium text-[18px] leading-[1.2] md:text-[21px]">
							{symbol} {chance > 50 ? "↑" : chance < 50 ? "↓" : ""}
						</b>
						<span>{Math.round(Math.max(chance, 100 - chance))}% sure</span>
						<small
							className={cn(
								"font-semibold text-[14px]",
								isRight === null
									? "text-ink-soft"
									: isRight
										? "text-good"
										: "text-bad",
							)}
						>
							{isRight === null ? "No side" : isRight ? "✓ right" : "✕ wrong"}
						</small>
					</li>
				))}
			</ul>
			<p className="text-ink-soft text-[14px]">{verdict}</p>
		</>
	);
}
