import {
	type DealOutcome,
	DealRow,
	exactAmount,
	hasSide,
	resultAmounts,
} from "#/features/market";
import { type Asset, AssetPair } from "#/features/product-display";
import { paperFor } from "#/widgets/banknotes";
import { SectionHeader } from "@/components/ui/section-header";
import { cn } from "@/lib/utils";

type Call = { up: boolean; confidence: number; right: boolean };
type Answer = {
	symbol: string;
	/** Null when the seller skipped the coin. */
	call: Call | null;
};
export type SellerResult = {
	id: string;
	round?: string;
	assets: readonly Asset[];
	time: string;
	price: bigint;
	back: bigint;
	outcome: DealOutcome;
	answers?: readonly Answer[];
	href: string;
};

const figure =
	"font-heading text-[23px] md:text-[28px] leading-[1.3] tracking-tight font-medium";
const bands = [
	[60, "Up to 64% sure"],
	[70, "65 to 74% sure"],
	[80, "75% and more"],
] as const;
const papers = {
	0: "bg-[#e6eaf3]",
	60: "bg-[#fbe7cb]",
	70: "bg-[#e8e2fa]",
	80: "bg-mint",
};
const hour = (row: SellerResult) => row.time.split(" to ")[0];
const abs = (units: bigint) => (units < 0n ? -units : units);

/** Only calls with a side in opened forecasts. A skipped coin and a call of 45% to 55% are neither right nor wrong. */
function countedCalls(hours: readonly SellerResult[]) {
	return hours.flatMap(({ outcome, answers = [] }) =>
		typeof outcome === "string"
			? []
			: answers.flatMap(({ symbol, call }) =>
					call && hasSide(call.confidence) ? [{ symbol, ...call }] : [],
				),
	);
}

function HourBars({ hours }: { hours: readonly SellerResult[] }) {
	const bars = hours
		.map((row) => ({
			...resultAmounts(row.price, row.back),
			gain: row.back - row.price,
			id: row.id,
			time: hour(row),
		}))
		.reverse();
	let max = 1n;
	for (const { gain } of bars) if (abs(gain) > max) max = abs(gain);
	return (
		<figure>
			<div
				role="img"
				aria-label={bars
					.map((bar) => `${bar.time}: ${bar.result} USDC`)
					.join(", ")}
				className="relative flex h-[104px] gap-1.5 px-0.5 before:absolute before:inset-x-0 before:top-1/2 before:h-px before:bg-ink"
			>
				{bars.map(({ id, time, result, gain, sign }) => (
					<span
						key={id}
						title={`${time}, ${result} USDC for a buyer`}
						className="relative flex-1"
					>
						<span
							className={`absolute inset-x-0 rounded-xs ${sign > 0 ? "bottom-1/2 bg-good" : "top-1/2 bg-[#8b94b6]"}`}
							style={{
								// The exact amounts, so that rounding never draws a bar where nothing was won or paid.
								height:
									sign === 0
										? 0
										: Math.max(2, Number((abs(gain) * 4600n) / max) / 100),
							}}
						/>
					</span>
				))}
			</div>
			<figcaption className="mt-1 flex items-center justify-between gap-1 text-sm text-ink-soft">
				{bars[0]?.time}
				<span className="flex flex-wrap justify-center gap-x-5">
					<span>
						<i className="mr-2 inline-block size-3 rounded-xs bg-good" />
						buyer won
					</span>
					<span>
						<i className="mr-2 inline-block size-3 rounded-xs bg-[#8b94b6]" />
						buyer paid
					</span>
				</span>
				{bars.at(-1)?.time}
			</figcaption>
		</figure>
	);
}

export function SellerHistory({
	name,
	results,
}: {
	name: string;
	results: readonly SellerResult[];
}) {
	const hours = results.filter((row) => row.outcome !== "cancelled");
	if (!hours.length)
		return <p className="text-ink-soft">No finished forecasts yet.</p>;
	const paid = hours.reduce((sum, row) => sum + row.price, 0n);
	const { back, sign, result } = resultAmounts(
		paid,
		hours.reduce((sum, row) => sum + row.back, 0n),
	);
	const unopened = hours.filter((row) => row.outcome === "never-opened").length;
	// A round without a single call says nothing about the seller.
	const rounds = hours.filter(
		({ outcome }) => typeof outcome === "string" || outcome.calls > 0,
	).length;
	const calls = countedCalls(hours);
	const coins = [...new Set(calls.map((call) => call.symbol))];
	return (
		<div className="grid min-w-0 gap-9">
			<section className="grid min-w-0 gap-4">
				<SectionHeader level={3} title={`How good is ${name}?`} />
				<dl className="grid grid-cols-2 gap-4 text-sm text-ink-soft md:grid-cols-[repeat(auto-fit,minmax(112px,1fr))]">
					{coins.map((symbol) => {
						const own = calls.filter((call) => call.symbol === symbol);
						return (
							<div key={symbol}>
								<dt>Right about {symbol}</dt>
								<dd className={`${figure} text-ink`}>
									{own.filter((call) => call.right).length} of {own.length}
								</dd>
							</div>
						);
					})}
					<div>
						<dt>Rounds</dt>
						<dd className={`${figure} text-ink`}>{rounds}</dd>
					</div>
					<div>
						<dt>{sign < 0 ? "Cost of buying all" : "Won by buying all"}</dt>
						<dd className={`${figure} text-ink`}>
							{result.replace(/^[+−]/, "")}
						</dd>
					</div>
				</dl>
				<p className="text-sm text-ink-soft">
					Somebody who bought every forecast paid {exactAmount(paid)} USDC and
					got {back} back. The bars show each hour.
					{unopened > 0
						? ` ${unopened} of ${rounds} rounds never opened: no answers to count, but the buyers were paid.`
						: null}
				</p>
				<HourBars hours={hours} />
			</section>
			{hours.some((row) => row.answers) && (
				<section className="grid gap-4">
					<SectionHeader
						level={3}
						title={`Is ${name} right when it is sure?`}
						description="The surer a wrong seller is, the more a buyer gets back."
					/>
					<dl className="grid grid-cols-3 gap-2">
						{bands.map(([tier, label]) => {
							const matches = calls.filter(
								(call) => paperFor(call.confidence) === tier,
							);
							return (
								<div
									key={tier}
									className={`rounded-lg p-2.5 text-xs sm:p-4 sm:text-sm ${papers[tier]}`}
								>
									<dt>{label}</dt>
									<dd>
										<strong className={`${figure} block`}>
											{matches.length
												? `${matches.filter((call) => call.right).length} of ${matches.length}`
												: "None yet"}
										</strong>
										{matches.length ? "calls right" : "no such calls"}
									</dd>
								</div>
							);
						})}
					</dl>
				</section>
			)}
		</div>
	);
}

function Answers({ outcome, answers }: SellerResult) {
	if (typeof outcome === "string") {
		const cancelled = outcome === "cancelled";
		return (
			<span className="text-ink-soft">
				<strong className="block font-semibold">
					{cancelled ? "Cancelled, no price" : "Never opened"}
				</strong>
				<small className="text-sm">
					{cancelled
						? "The buyer got all the money back"
						: "The seller did not open it and paid for that"}
				</small>
			</span>
		);
	}
	return (
		<span className="grid min-w-0 auto-cols-fr grid-flow-col gap-2 md:gap-3">
			{answers?.map(({ symbol, call }) => {
				const counts = call !== null && hasSide(call.confidence);
				return (
					<span
						key={symbol}
						className={`rounded-lg px-3 py-2 ${papers[counts ? paperFor(call.confidence) : 0]}`}
					>
						<strong className="block font-semibold">
							{symbol}
							{call ? ` ${call.up ? "↑" : "↓"} ${call.confidence}%` : null}
						</strong>
						<small
							className={cn(
								"text-sm",
								counts && (call.right ? "text-good" : "text-[#9a2b16]"),
							)}
						>
							{counts
								? call.right
									? "✓ Right"
									: "✕ Wrong"
								: call
									? "No side"
									: "Skipped"}
						</small>
					</span>
				);
			})}
		</span>
	);
}

export function EveryHour({
	name,
	results,
}: {
	name: string;
	results: readonly SellerResult[];
}) {
	return (
		<section className="grid min-w-0 gap-4">
			<SectionHeader
				level={3}
				title="Every hour"
				description={`What ${name} said about each coin, whether it was right, and what a buyer of one copy won or paid.`}
			/>
			<ul aria-label="Results of the seller" className="border-t border-ink">
				{results.map((row) => {
					if (!row.answers && typeof row.outcome !== "string")
						return (
							<DealRow
								key={row.id}
								title={row.time}
								coins={<AssetPair assets={row.assets} />}
								outcome={row.outcome}
								paid={row.price}
								back={row.back}
								href={row.href}
							/>
						);
					const { back, result, sign } = resultAmounts(row.price, row.back);
					return (
						<li key={row.id} className="border-b border-line">
							<a
								className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-3 wrap-anywhere hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue md:grid-cols-[70px_minmax(0,1fr)_130px]"
								href={row.href}
							>
								<span>
									<strong className="block font-semibold">{hour(row)}</strong>{" "}
									{row.round && (
										<small className="text-sm text-ink-soft">
											Round {row.round}
										</small>
									)}
								</span>{" "}
								<span className="col-span-2 row-start-2 md:col-span-1 md:row-auto">
									<Answers {...row} />
								</span>{" "}
								<span className="text-right">
									<strong
										className={`block font-semibold ${sign > 0 ? "text-good" : ""}`}
									>
										{result}
									</strong>
									<small className="text-sm text-ink-soft">
										{back} back of {exactAmount(row.price)}
									</small>
								</span>
							</a>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
