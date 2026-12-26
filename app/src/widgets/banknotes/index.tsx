import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
	BanknoteNumeral,
	BanknotePattern,
	GuillocheRibbon,
	type Paper,
} from "./artwork";
import { NOTE, paperFor } from "./press";

export type { Paper } from "./artwork";
export {
	BanknoteNumeral,
	BanknotePattern,
	GuillocheRibbon,
	GuillocheRosette,
	SellerAvatar,
} from "./artwork";
export { Rim } from "./large-artwork";
export {
	LargeBanknote,
	type LargeBanknoteProps,
	type NoteCoupon,
	type NoteFace,
} from "./large-banknote";
export { paperFor } from "./press";

type Stub = { label?: string; amount: string; caption: string };
export type BanknoteProps = {
	/** The full address. A shortened one gives another drawing. */
	address: string;
	label: string;
	caption: string;
	stub: Stub;
} & (
	| { state: "sealed" | "never"; confidence?: never; value?: never }
	| { state: "cancelled"; value: string; confidence?: never }
	| {
			state: "opened";
			confidence: number;
			value?: string;
			outcome?: "held" | "missed" | "mixed";
	  }
);

const shadow =
	"drop-shadow-[0_0_.6px_rgb(10_14_50/.45)] drop-shadow-[0_8px_14px_rgb(10_14_50/.1)]";
const amount = "font-heading font-medium leading-tight tracking-tight";

export function BanknoteStub({
	paper,
	label,
	amount: value,
	caption,
	torn,
}: { paper: Paper; torn?: boolean } & Stub) {
	return (
		<div
			className={cn(
				"relative grid place-content-center justify-items-center gap-1 rounded-r-[10px] px-2 text-center text-[13px] @[540px]:px-3.5 @[540px]:text-sm",
				torn && "translate-x-3 translate-y-[3px] rotate-[1.6deg]",
			)}
			style={{
				background: NOTE[paper].paper,
				mask: "radial-gradient(circle at 0 50%,transparent 3px,black 3.6px) 0 0/100% 11.6px round",
			}}
		>
			<GuillocheRibbon paper={paper} variant="stub" />
			{label && <p>{label}</p>}
			<div
				className={cn(
					amount,
					"text-[clamp(16px,6cqw,25px)] @[410px]:text-[30px] @[540px]:text-4xl",
				)}
			>
				{value}
			</div>
			<p>{caption}</p>
		</div>
	);
}

export function BanknoteStamp({ state }: { state: "never" | "cancelled" }) {
	return (
		<span
			className={cn(
				"absolute bottom-0 left-1/2 -translate-x-1/2 -rotate-9 whitespace-nowrap rounded-lg border-[3px] bg-white px-3 py-2 font-heading text-[clamp(16px,5cqw,30px)] font-semibold leading-none",
				state === "never" ? "text-bad" : "text-ink",
			)}
		>
			{state === "never" ? "Never opened" : "Cancelled"}
		</span>
	);
}

export function Banknote(props: BanknoteProps) {
	const { state, address, stub, label, caption } = props;
	const paper =
		state === "opened"
			? paperFor(props.confidence)
			: state === "cancelled"
				? 0
				: "navy";
	const torn =
		state === "never" || (state === "opened" && props.outcome === "missed");
	const held = state === "opened" && props.outcome === "held";
	return (
		<div className="@container">
			<figure
				key={paper}
				aria-label={
					state === "never"
						? "Never opened forecast"
						: paper === "navy"
							? "Sealed forecast"
							: state === "cancelled"
								? "Cancelled forecast"
								: "Opened forecast"
				}
				className={cn(
					shadow,
					"relative grid min-h-[164px] grid-cols-[minmax(0,1fr)_min(40%,122px)] text-sm leading-snug wrap-anywhere @[410px]:min-h-[206px] @[410px]:grid-cols-[minmax(0,1fr)_156px] @[540px]:min-h-[232px] @[540px]:grid-cols-[minmax(0,1fr)_190px]",
					paper === "navy" ? "text-white" : "text-ink",
					torn && "pr-3.5",
					(state === "never" || state === "cancelled") &&
						"mb-5 pb-9 @[410px]:pb-12",
				)}
			>
				<div
					className="relative flex flex-col justify-between rounded-l-[10px] px-[4cqw] py-6 @[410px]:px-6 @[410px]:py-8 @[410px]:text-[15px] @[540px]:px-8"
					style={{
						background: NOTE[paper].paper,
						mask: "radial-gradient(circle at 100% 50%,transparent 3px,black 3.6px) 0 0/100% 11.6px round",
					}}
				>
					<BanknotePattern
						paper={paper}
						address={address}
						cut={torn}
						held={held}
					/>
					<p className="relative">{label}</p>
					<div
						className={cn(
							amount,
							"relative w-fit rounded text-[clamp(20px,8cqw,33px)] @[410px]:text-[40px] @[540px]:text-[56px]",
						)}
						style={{ backgroundColor: NOTE[paper].paper }}
					>
						{state === "opened"
							? (props.value ?? `${props.confidence}%`)
							: state === "cancelled"
								? props.value
								: "Sealed"}
					</div>
					<p
						className="relative w-fit rounded"
						style={{ backgroundColor: NOTE[paper].paper }}
					>
						{caption}
					</p>
				</div>
				<BanknoteStub {...stub} paper={paper} torn={torn} />
				{(state === "never" || state === "cancelled") && (
					<BanknoteStamp state={state} />
				)}
			</figure>
		</div>
	);
}

export function ConfidenceNote({
	address,
	confidence,
	call,
	result,
}: {
	/** The full address. A shortened one gives another drawing. */
	address: string;
	confidence: number;
	call: string;
	result?: "Right" | "Wrong";
}) {
	const paper = paperFor(confidence);
	return (
		<div className="@container">
			<figure
				key={paper}
				aria-label={call}
				className="relative flex min-h-[104px] items-center gap-[4cqw] overflow-hidden rounded-[10px] px-[4cqw] text-ink @[440px]:min-h-[118px]"
				style={{ background: NOTE[paper].paper }}
			>
				<BanknotePattern
					paper={paper}
					address={address}
					confidenceNote
					cut={result === "Wrong"}
				/>
				<div className="text-[clamp(26px,11cqw,40px)] @[440px]:text-[64px]">
					<BanknoteNumeral confidence={confidence} paper={paper} />
				</div>
				<div
					className="relative max-w-[46%] rounded p-1 leading-snug wrap-anywhere"
					style={{ background: NOTE[paper].paper }}
				>
					<strong>{call}</strong>
					{result && (
						<p
							className={cn(
								"font-semibold",
								result === "Right" ? "text-good" : "text-bad",
							)}
						>
							{result}
						</p>
					)}
				</div>
			</figure>
		</div>
	);
}

export function BanknoteFan({
	notes,
}: {
	notes: readonly { confidence: number; amount: string }[];
}) {
	return (
		<ol className="@container grid text-ink">
			{notes.map(({ confidence, amount: value }) => (
				<li
					key={confidence}
					className={cn(
						shadow,
						"relative flex h-[150px] items-start justify-between rounded-lg px-3 pt-4 not-first:-mt-[88px] @[440px]:h-[210px] @[440px]:px-6 @[440px]:not-first:-mt-[134px]",
					)}
					style={{ background: NOTE[paperFor(confidence)].paper }}
				>
					<GuillocheRibbon variant="fan" paper={paperFor(confidence)} />
					<div className="text-[clamp(28px,11cqw,36px)] @[440px]:text-[48px]">
						<BanknoteNumeral
							confidence={confidence}
							paper={paperFor(confidence)}
						/>
					</div>
					<div
						className={cn(
							amount,
							"relative pt-2 text-[clamp(18px,7cqw,25px)] @[440px]:text-[32px]",
						)}
					>
						{value} <small className="font-sans text-sm">USDC</small>
					</div>
				</li>
			))}
		</ol>
	);
}

const backgrounds = {
	win: "bg-good text-white",
	half: "bg-[#9cd9c3]",
	paid: "bg-lilac",
	never: "bg-coral",
	cancelled: "bg-line",
	waiting: "bg-sand",
	earn: "bg-good text-white",
	lose: "bg-lilac",
};
export function ResultBanner({
	status,
	label,
	title,
	description,
	children,
}: {
	status: keyof typeof backgrounds;
	label: string;
	title: string;
	description: string;
	children: ReactNode;
}) {
	return (
		<section
			aria-label={label}
			className={cn("@container rounded-lg text-ink", backgrounds[status])}
		>
			<div className="grid items-center gap-6 p-[4cqw] @[840px]:grid-cols-[1fr_46%]">
				<div className="grid justify-items-start gap-4">
					<span className="rounded-full border border-current px-3 py-1 font-semibold">
						{label}
					</span>
					<h3 className={cn(amount, "text-[clamp(26px,6cqw,54px)]")}>
						{title}
					</h3>
					<p>{description}</p>
				</div>
				<div className="min-w-0">{children}</div>
			</div>
		</section>
	);
}
