import NextLink from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { ComparisonBar, RankingBar } from "@/components/ui/scale-bar";
import { cn } from "@/lib/utils";

const accuracy = [
	{ name: "Meridian", right: 64, note: "64 of 100 calls" },
	{ name: "Slowhand and Daughters", right: 50, note: "20 of 40 calls" },
	{ name: "Plumb", right: 42, note: "21 of 50 calls" },
	{ name: "Lantern", right: null, note: "0 calls" },
];

/** The seller who paid extra more often is first, although the other one paid more. */
const paidExtra = [
	{ name: "Seller A", extra: 8, deals: 10, result: "+0.12" },
	{ name: "Seller B", extra: 4, deals: 10, result: "+0.90" },
];

const link =
	"rounded-[6px] hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue";
const rankingRow =
	"grid grid-cols-[96px_minmax(0,1fr)_44px] items-center gap-3 sm:grid-cols-[36px_150px_minmax(0,1fr)_52px]";

function RankingBarExample() {
	return (
		<div>
			<p className={cn(rankingRow, "pb-2 text-sm font-semibold")}>
				<span className="col-start-2 justify-self-center whitespace-nowrap sm:col-start-3">
					Coin flip, 50%
				</span>
			</p>
			<ol>
				{accuracy.map(({ name, right, note }) => (
					<li key={name}>
						<NextLink
							href="/prototype.html?s=b1"
							className={cn(rankingRow, link, "min-h-[54px]")}
						>
							<Avatar size="sm" className="max-sm:hidden">
								{name[0]}
							</Avatar>
							<span className="grid min-w-0">
								<span className="truncate font-semibold">{name}</span>
								<span className="text-sm text-ink-soft">{note}</span>
							</span>
							<RankingBar
								label="Right calls"
								value={right}
								max={100}
								valueText={`${right}%`}
								missingText="No calls yet"
								benchmark={{ value: 50, label: "a coin flip, 50%" }}
							/>
							<span
								aria-hidden="true"
								className={cn(
									"text-right text-[17px]",
									right !== null && right > 50
										? "font-semibold"
										: "text-ink-soft",
								)}
							>
								{right === null ? "–" : `${right}%`}
							</span>
						</NextLink>
					</li>
				))}
			</ol>
		</div>
	);
}

function ComparisonBarExample() {
	return (
		<ul className="border-b border-line">
			{paidExtra.map(({ name, extra, deals, result }) => {
				const share = `${Math.round((extra / deals) * 100)}%`;
				return (
					<li key={name} className="border-t border-line">
						<NextLink
							href="/prototype.html?s=b1"
							className={cn(
								link,
								"grid grid-cols-[minmax(0,1fr)_72px_52px] items-center gap-3 py-2.5 sm:grid-cols-[36px_110px_minmax(0,1fr)_72px_52px]",
							)}
						>
							<Avatar size="sm" className="max-sm:hidden">
								{name.at(-1)}
							</Avatar>
							<span className="grid min-w-0">
								<span className="truncate font-semibold">{name}</span>
								<span className="text-sm text-ink-soft">
									{extra} of {deals} deals
								</span>
							</span>
							<ComparisonBar
								label="Paid extra"
								value={extra}
								max={deals}
								valueText={share}
								className="max-sm:col-span-full max-sm:row-start-2"
							/>
							<span aria-hidden="true" className="grid">
								<span className="font-semibold">{share}</span>
								<span className="text-sm text-ink-soft">paid extra</span>
							</span>
							<span className="text-right font-semibold text-good">
								{result}
							</span>
						</NextLink>
					</li>
				);
			})}
		</ul>
	);
}

export { ComparisonBarExample, RankingBarExample };
