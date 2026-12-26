import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { type CallCount, shareText } from "../domain/calls";
import { LAST_ROUNDS, LastRounds, roundResults } from "./last-rounds";

const wide = "max-md:hidden";
/** Only a wide screen has room for the last rounds in a column of their own. */
const widest = "max-[68.8rem]:hidden";
/** The space before every column but the first. In rem, because Tailwind cannot sort px after `md`. */
const column = "pl-1 md:pl-[9px] min-[68.8rem]:pl-3.5";

export type SellerRow = CallCount & {
	id: string;
	/** The mark and the name. Below 68.8rem also `LastRounds`, because their column is hidden there. */
	identity: ReactNode;
	/** Opens the card of the seller from the whole row. */
	link: { href: string; onClick?: React.MouseEventHandler };
	/** The rounds with a call, oldest first. */
	rounds: readonly CallCount[];
	/** The same calls by the symbol of the coin. */
	coins: ReadonlyMap<string, CallCount>;
	/** How sure the seller was on average, in percent. */
	sure: number;
	/** The seller promised far more than it knew. */
	isTooSure: boolean;
	/** What all the sales brought the seller, as text in USDC with its sign. */
	result: { kind: "earned" | "lost" | "even"; amount: string };
	/** Right more often than a coin flip. */
	isBetter: boolean;
};

/** How every seller did: all calls together, what the seller said, the last rounds and each coin. The rows come in their order. */
export function SellerRanking({
	rows,
	coinMark,
	more,
}: {
	rows: readonly SellerRow[];
	coinMark: (symbol: string) => ReactNode;
	/** Below the table: the button that brings the next rows. */
	more?: ReactNode;
}) {
	const totals = new Map<string, number>();
	for (const { coins } of rows)
		for (const [symbol, { calls }] of coins)
			totals.set(symbol, (totals.get(symbol) ?? 0) + calls);
	const symbols = [...totals]
		.sort((one, other) => other[1] - one[1])
		.map(([symbol]) => symbol);
	const head = cn(
		column,
		"h-[46px] font-normal max-md:text-[12px] max-[22rem]:text-[11px]",
	);
	return (
		<Card
			tone="paper"
			size="summary"
			className="overflow-hidden px-3.5 pt-2 pb-[18px] max-[24.3rem]:px-2.5 md:px-7 md:pt-3.5 md:pb-[26px]"
		>
			{/* The table gets as narrow as its words allow, and only then it scrolls. The inner box cuts off the links of the rows, which are 100vw long, and leaves room for the outline of a row. */}
			<div className="-ml-1.5 overflow-x-auto">
				<div className="w-fit min-w-full overflow-clip pb-1.5 pl-1.5">
					<table className="w-full border-collapse text-left">
						<caption className="sr-only">
							The share of right calls of each seller
						</caption>
						<thead className="border-ink border-b-[1.5px] text-[14px] text-ink-soft">
							<tr>
								<th scope="col" className="h-[46px] font-normal">
									Seller
								</th>
								<th scope="col" className={cn(head, "text-right")}>
									Right
								</th>
								<th scope="col" className={cn(head, wide, "text-right")}>
									Says
								</th>
								<th scope="col" className={cn(head, widest)}>
									Last {LAST_ROUNDS} rounds
								</th>
								{symbols.map((symbol) => (
									<th
										key={symbol}
										scope="col"
										className={cn(head, "min-[68.8rem]:w-[14%]")}
									>
										<span className="flex items-center gap-1.5 font-semibold text-ink max-[68.8rem]:flex-col max-[68.8rem]:items-start max-[68.8rem]:gap-0.5 max-[68.8rem]:py-1.5 md:text-base">
											{coinMark(symbol)}
											{symbol}
										</span>
									</th>
								))}
								<th scope="col" className={cn(head, wide, "text-right")}>
									USDC
								</th>
							</tr>
						</thead>
						<tbody>
							{rows.map((row) => (
								<Row key={row.id} row={row} symbols={symbols} />
							))}
						</tbody>
					</table>
				</div>
			</div>
			<p className="mt-2.5 flex flex-wrap gap-x-[22px] gap-y-1.5 text-[14px] text-ink/90">
				{roundResults.map(({ legend, look }) => (
					<span key={legend} className="flex items-center gap-2">
						<i className={cn("w-[22px] border-b-3", look)} /> {legend}
					</span>
				))}
			</p>
			{more}
		</Card>
	);
}

function Row({ row, symbols }: { row: SellerRow; symbols: string[] }) {
	const { identity, link, rounds, coins, sure, isTooSure, result, isBetter } =
		row;
	const cell = cn(column, "py-1 md:py-[5px]");
	return (
		<tr className="border-ink/13 border-b hover:bg-ink/5">
			<th scope="row" className="relative font-normal">
				{/* The whole row is the link. It starts in the first cell, because older Safari cannot place it in a row. */}
				<a
					{...link}
					className="flex min-h-[60px] items-center max-[68.8rem]:py-1.5 rounded-[6px] after:absolute after:inset-0 after:right-[-100vw] focus-visible:outline-2 focus-visible:outline-brand-blue focus-visible:outline-offset-3 max-md:text-[14px] max-[22rem]:text-[12px]"
				>
					{identity}
				</a>
			</th>
			<td className={cn(cell, "text-right")}>
				<span
					className={cn(
						"font-heading font-medium text-[17px] max-[22rem]:text-[15px] md:text-[25px]",
						isBetter ? "text-ink" : "text-ink-soft",
					)}
				>
					{shareText(row)}
				</span>
			</td>
			<td className={cn(cell, wide, "text-right")}>
				<span className={isTooSure ? "text-bad" : "text-ink-soft"}>
					{Math.round(sure)}%
				</span>
			</td>
			<td className={cn(cell, widest)}>
				<LastRounds rounds={rounds} />
			</td>
			{symbols.map((symbol) => (
				<td key={symbol} className={cell}>
					<Coin count={coins.get(symbol)} />
				</td>
			))}
			<td className={cn(cell, wide, "text-right")}>
				<span
					className={cn(
						"font-heading font-medium text-[18px]",
						result.kind === "earned" && "text-brand-blue",
						result.kind === "lost" && "text-bad",
					)}
				>
					{result.amount}
				</span>
			</td>
		</tr>
	);
}

/** So far from a coin flip, in percentage points, the line under a share is as long as it gets. */
const FAR = 15;

/** The further from a coin flip, the longer the line: blue is better, red is worse. Close to it there is none. Its length follows the size of the text. Phones have no room for the percent sign: the column "Right" keeps it. */
function Coin({ count }: { count: CallCount | undefined }) {
	if (!count?.calls)
		return (
			<>
				<span aria-hidden="true">…</span>
				<span className="sr-only">No calls</span>
			</>
		);
	const distance = (count.rightCalls / count.calls) * 100 - 50;
	const length = Math.min(1, Math.abs(distance) / FAR);
	return (
		<span className="inline-grid justify-items-center gap-1 font-heading font-medium text-[14px] max-[22rem]:text-[12px] md:text-[18px]">
			<span>
				{Math.round((count.rightCalls / count.calls) * 100)}
				<span className="max-md:hidden">%</span>
			</span>
			<i
				aria-hidden="true"
				className={cn(
					"h-0.5 max-w-full",
					distance > 0 ? "bg-brand-blue" : "bg-brand-red",
				)}
				style={{ width: length < 0.1 ? 0 : `${length * 2.2}em` }}
			/>
		</span>
	);
}
