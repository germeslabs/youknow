import { cn } from "@/lib/utils";

/** What a card says about its forecast. Times and amounts are texts. No state but the last two is a result. */
export type ForecastStatusProps =
	| { kind: "sale" | "shut"; opensAt: string }
	| { kind: "running"; publicAt: string }
	| { kind: "counting" | "cancelled" | "unopened" }
	/** In USDC for one copy. */
	| { kind: "paid" | "earned"; amount: string };

export function ForecastStatus(props: ForecastStatusProps) {
	switch (props.kind) {
		case "sale":
			return (
				<Panel title="Sealed" text={`Buyers read it at ${props.opensAt}`} />
			);
		case "shut":
			return (
				<Panel title="Sealed" text={`Opens for buyers at ${props.opensAt}`} />
			);
		case "running":
			return <Panel title="Sealed" text={`Public after ${props.publicAt}`} />;
		case "counting":
			return <Panel title="Time is up" text="Counting the result" />;
		case "cancelled":
			return <Panel title="Cancelled" text="The buyers got their money back" />;
		case "unopened":
			return (
				<Panel title="Never opened" text="So the buyers were paid" isPaid />
			);
		case "earned":
			return (
				<Panel title="The seller earned" text={`${props.amount} USDC a copy`} />
			);
		case "paid":
			return <SellerPayment amount={props.amount} />;
	}
}

function Panel({
	title,
	text,
	isPaid = false,
}: {
	title: string;
	text: string;
	isPaid?: boolean;
}) {
	return (
		<div
			className={cn(
				"grid gap-0.5 rounded-[12px] border px-5 py-[22px]",
				isPaid ? "border-transparent bg-paper-mint" : "border-line bg-ground",
			)}
		>
			<b className="font-heading font-medium text-[21px] leading-[1.2] tracking-[-.02em] md:text-[25px]">
				{title}
			</b>
			<span className="text-ink-soft">{text}</span>
		</div>
	);
}

/** A single decorative path, shared across renders as the round clock ticks. */
const payoutLines = Array.from(
	{ length: 27 },
	(_, i) =>
		`M-2 ${68 + i * 3.1} C70 ${130 + i * 1.2} 112 ${-42 + i * 5.8} 170 ${9 + i * 2.8} S236 ${28 - i * 3} 255 ${-35 - i * 3}`,
).join(" ");

function SellerPayment({ amount }: { amount: string }) {
	return (
		<div className="relative isolate grid min-h-[111px] content-center gap-[3px] overflow-hidden rounded-[12px] bg-paper-mint px-[22px] py-5 font-medium text-[#36475b] text-[15px] max-[440px]:min-h-[104px] max-[440px]:p-4">
			<svg
				aria-hidden="true"
				viewBox="0 0 230 110"
				preserveAspectRatio="none"
				className="absolute right-0 bottom-0 -z-1 h-full w-[48%] opacity-52 [mask-image:linear-gradient(90deg,transparent,black_67%)] max-[440px]:w-[38%] max-[440px]:opacity-40"
			>
				<path d={payoutLines} fill="none" stroke="#459e88" strokeWidth="0.78" />
			</svg>
			<div>The seller paid</div>
			<div className="font-normal text-ink-soft max-[440px]:text-[14px]">
				<strong className="mr-1 font-heading font-medium text-[32px] text-ink leading-[1.24] tracking-[-.035em] max-[440px]:text-[28px]">
					{amount}
				</strong>{" "}
				<span className="mr-0.5 font-semibold text-[16px] text-ink tracking-[-.02em] max-[440px]:text-[14px]">
					USDC
				</span>{" "}
				per copy
			</div>
		</div>
	);
}
