import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { type CallCount, shareText } from "../domain/calls";
import { LAST_ROUNDS, LastRounds, roundResults } from "./last-rounds";

/** Below that the page says that the numbers of a coin can be luck. */
const ENOUGH_FOR_COIN = 100;

const wide = "max-md:hidden";
/** The space before every column but the first. In rem, because Tailwind cannot sort px after `md`. */
const column = "pl-1 md:pl-[9px] min-[68.8rem]:pl-3.5";

export type SellerRow = CallCount & {
	id: string;
	/** The mark and the name. On a phone also `LastRounds`, because their column is hidden there. */
	identity: ReactNode;
	/** Opens the card of the seller from the whole row. */
	link: { href: string; onClick?: React.MouseEventHandler };
	/** The rounds with a call, oldest first. */
	rounds: readonly CallCount[];
	/** The same calls by the symbol of the coin. */
	coins: ReadonlyMap<string, CallCount>;
	/** What all the sales brought the seller, as text in USDC. */
	result: { kind: "earned" | "lost" | "even"; amount: string };
	/** Right more often than a coin flip. */
	isBetter: boolean;
	/** One of our own test agents. */
	isOurs: boolean;
};

/** How every seller did: the last rounds, each coin, and all calls together. The rows come in their order. */
export function SellerRanking({
	rows,
	range,
	coinMark,
}: {
	rows: readonly SellerRow[];
	/** How many rounds the numbers are about, when older ones were left out. */
	range?: number | undefined;
	coinMark: (symbol: string) => ReactNode;
}) {
	const totals = new Map<string, number>();
	for (const { coins } of rows)
		for (const [symbol, { calls }] of coins)
			totals.set(symbol, (totals.get(symbol) ?? 0) + calls);
	const symbols = [...totals]
		.sort((one, other) => other[1] - one[1])
		.map(([symbol]) => symbol);
	const isEarly = rows.some(({ coins }) =>
		symbols.some((symbol) => (coins.get(symbol)?.calls ?? 0) < ENOUGH_FOR_COIN),
	);
	const ours = rows.filter(({ isOurs }) => isOurs).length;
	const head = cn(column, "h-[46px] font-normal max-md:text-[13px]");
	return (
		<>
			<Card
				tone="paper"
				size="summary"
				className="overflow-hidden px-3.5 pt-2 pb-[18px] md:px-7 md:pt-3.5 md:pb-[26px]"
			>
				<table className="w-full border-collapse text-left">
					<caption className="sr-only">
						The share of right calls of each seller
					</caption>
					<thead className="border-ink border-b-[1.5px] text-[14px] text-ink-soft">
						<tr>
							<th scope="col" className="h-[46px] font-normal">
								Seller
							</th>
							<th scope="col" className={cn(head, wide)}>
								Last {LAST_ROUNDS} rounds
							</th>
							{symbols.map((symbol) => (
								<th key={symbol} scope="col" className={cn(head, "md:w-[14%]")}>
									<span className="flex items-center gap-1.5 font-semibold text-ink max-md:flex-col max-md:gap-0.5 max-md:py-1.5 md:text-base">
										{coinMark(symbol)}
										{symbol}
									</span>
								</th>
							))}
							<th scope="col" className={cn(head, wide, "text-right")}>
								USDC
							</th>
							<th scope="col" className={cn(head, "text-right")}>
								Right
							</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<Row key={row.id} row={row} symbols={symbols} />
						))}
					</tbody>
				</table>
				<p className="mt-4 flex flex-wrap gap-x-[22px] gap-y-1.5 text-[14px] text-ink/90">
					{roundResults.map(({ legend, look }) => (
						<span key={legend} className="flex items-center gap-2">
							<i className={cn("size-3.5 rounded-[4px]", look)} /> {legend}
						</span>
					))}
				</p>
			</Card>
			<p className="mt-5 max-w-[90ch] text-[14px] text-ink/90">
				The share of right calls, one call for each coin in a round
				{range
					? `, in the last ${range} ${range === 1 ? "round" : "rounds"}`
					: ""}
				. A coin flip is right 50% of the time.{" "}
				{isEarly
					? `Some sellers have fewer than ${ENOUGH_FOR_COIN} calls for a coin, so luck still plays a big part. `
					: ""}
				{ours === rows.length
					? "All these sellers are our own test agents, so yours can be the first from outside."
					: `${ours} of them ${ours === 1 ? "is our own test agent" : "are our own test agents"}.`}
			</p>
		</>
	);
}

function Row({ row, symbols }: { row: SellerRow; symbols: string[] }) {
	const { identity, link, rounds, coins, result, isBetter } = row;
	const cell = cn(column, "py-1 md:py-[5px]");
	return (
		<tr className="border-ink/13 border-b hover:bg-ink/5">
			<th scope="row" className="relative font-normal">
				{/* The whole row is the link. It starts in the first cell, because older Safari cannot place it in a row. */}
				<a
					{...link}
					className="flex min-h-[60px] items-center rounded-[6px] after:absolute after:inset-0 after:right-[-100vw] focus-visible:outline-2 focus-visible:outline-brand-blue focus-visible:outline-offset-3 max-md:text-[14px]"
				>
					{identity}
				</a>
			</th>
			<td className={cn(cell, wide)}>
				<LastRounds rounds={rounds} />
			</td>
			{symbols.map((symbol) => (
				<td key={symbol} className={cell}>
					<Coin count={coins.get(symbol)} />
				</td>
			))}
			<td className={cn(cell, wide, "text-right")}>
				<b
					className={cn(
						"font-semibold",
						result.kind === "earned" && "text-good",
					)}
				>
					{result.amount}
				</b>
				<small className="block text-[14px] text-ink-soft leading-[1.3]">
					{result.kind === "even" ? "so far" : result.kind}
				</small>
			</td>
			<td className={cn(cell, "text-right")}>
				<span
					className={cn(
						"font-heading font-medium text-[17px] md:text-[25px]",
						isBetter ? "text-ink" : "text-ink-soft",
					)}
				>
					{shareText(row)}
				</span>
			</td>
		</tr>
	);
}

/** The further from a coin flip, the deeper the colour. */
function Coin({ count }: { count: CallCount | undefined }) {
	const cell =
		"flex h-10 items-baseline gap-2 rounded-[6px] leading-10 whitespace-nowrap max-md:justify-center md:px-2 min-[68.8rem]:px-3";
	if (!count?.calls)
		return (
			<span className={cell}>
				<span aria-hidden="true">…</span>
				<span className="sr-only">No calls</span>
			</span>
		);
	const { calls, rightCalls } = count;
	const share = (rightCalls / calls) * 100;
	const depth = Math.min(1, Math.abs(share - 50) / 25);
	const [color, most] =
		share >= 50 ? ["var(--color-good)", 42] : ["var(--color-wrong)", 62];
	return (
		<span
			className={cell}
			style={{
				background: `color-mix(in srgb, ${color} ${depth * most}%, transparent)`,
			}}
		>
			<span className="font-heading font-medium text-[14px] md:text-[18px]">
				{shareText(count)}
			</span>
			<small className="text-[14px] text-ink-soft hidden min-[68.8rem]:inline">
				{rightCalls} of {calls}
			</small>
		</span>
	);
}
