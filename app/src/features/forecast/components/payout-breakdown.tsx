import { DisplayText } from "@/components/ui/display-text";
import { SectionHeader } from "@/components/ui/section-header";
import { StackedBar } from "@/components/ui/stacked-bar";
import { isUnderCent } from "../domain/ending";
import { formatExactUsdc, formatUsdc } from "../domain/money";

type Part = {
	label: string;
	units: bigint;
	fill: "solid" | "striped" | "good" | "muted";
	sign?: string;
};

export type Payout =
	| { side: "buyer" | "visitor"; price: bigint; back: bigint }
	| { side: "seller"; deposit: bigint; back: bigint };

function describe(payout: Payout): { title: string; parts: Part[] } {
	const { side, back } = payout;
	const paidIn = side === "seller" ? payout.deposit : payout.price;
	const change = back - paidIn;
	const isEven = isUnderCent(change);
	const own = { units: change < 0n ? back : paidIn, fill: "solid" } as const;
	if (side === "seller") {
		const parts: Part[] = [
			{
				...own,
				label: change < 0n && !isEven ? "Back to you" : "Your deposit, back",
			},
		];
		if (!isEven) {
			parts.push(
				change < 0n
					? { label: "To the buyers", units: -change, fill: "striped" }
					: { label: "You earned", units: change, fill: "good", sign: "+" },
			);
		}
		return { title: "Where the money went", parts };
	}
	const isBuyer = side === "buyer";
	const price = formatExactUsdc(paidIn);
	const parts: Part[] = [
		{
			...own,
			label:
				change > 0n && !isEven
					? `${isBuyer ? "Your" : "The"} price, back`
					: `Back to ${isBuyer ? "you" : "each buyer"}`,
		},
	];
	if (!isEven) {
		parts.push(
			change < 0n
				? { label: "To the seller", units: -change, fill: "muted" }
				: {
						label: "From the seller’s deposit",
						units: change,
						fill: "striped",
						sign: "+",
					},
		);
	}
	return {
		title: isBuyer
			? `Where your ${price} USDC went`
			: `Where ${price} USDC went`,
		parts,
	};
}

/** One bar with at most two parts: whose money went where. */
export function PayoutBreakdown(payout: Payout) {
	const { title, parts } = describe(payout);
	const total = parts.reduce((sum, part) => sum + part.units, 0n);
	return (
		<section className="grid min-w-0 gap-3">
			<SectionHeader title={title} level={3} />
			{/* The list below says the same in words. */}
			<StackedBar
				aria-hidden="true"
				className="h-[26px]"
				label={title}
				max={Number(total)}
				segments={parts.map(({ label, units, fill }) => ({
					label,
					fill,
					value: Number(units),
					valueText: formatUsdc(units),
				}))}
			/>
			<ul className="flex justify-between gap-4">
				{parts.map(({ label, units, sign }) => (
					<li key={label} className="grid min-w-0 not-first:text-right">
						<DisplayText>
							{sign}
							{formatUsdc(units)}
						</DisplayText>
						<span className="text-sm text-ink-soft">{label}</span>
					</li>
				))}
			</ul>
		</section>
	);
}
