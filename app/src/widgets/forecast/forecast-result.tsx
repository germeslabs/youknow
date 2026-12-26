import {
	answerOf,
	buyerPayout,
	type DealFacts,
	type Ending,
	endingOf,
	formatExactUsdc,
	formatSignedUsdc,
	formatUsdc,
	isUnderCent,
	returnLimits,
	sellerGain,
} from "#/features/forecast";
import type { Asset } from "#/features/product-display";
import { LargeBanknote, type NoteCoupon } from "#/widgets/banknotes";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Heading } from "@/components/ui/heading";
import { KeyValueList } from "@/components/ui/key-value-list";
import { Link } from "@/components/ui/link";
import { cn } from "@/lib/utils";
import {
	ForecastColumns,
	type ForecastStep,
	ForecastSteps,
	forecastQuestion,
} from "./forecast-layout";
import { noteFace, type OpenedCall } from "./forecast-note";
import { pillStyles, type ResultText, resultText } from "./result-text";

type FinishedCall = OpenedCall & { endedHigher: boolean };
export type ForecastResultProps = {
	/** Calls stay null until the public reveal. */
	facts: Omit<DealFacts, "calls"> & { calls: readonly FinishedCall[] | null };
	/** Public even in a cancelled round. */
	assets: readonly Asset[];
	round?: number;
	seller: { address: string; name?: string };
	price: bigint;
	/** Whether anybody bought a copy. */
	sold: number;
	starts: string;
	ends: string;
	revealDeadline: string;
	voidAfter: string;
	/** The payment on the block explorer. */
	transactionUrl?: string;
	onOtherSellers: () => void;
	onSameSeller: () => void;
	onFinishedRounds: () => void;
};

/** One copy: what it cost, what came back, and what the buyer won. Negative when the seller earned. */
type Settlement = {
	ending: Ending;
	price: bigint;
	back: bigint;
	change: bigint;
};

function coupons({ price, back, change }: Settlement): NoteCoupon[] {
	const gain = change > 0n && !isUnderCent(change);
	const first = {
		label: gain ? "Price, back" : "Came back",
		value: gain ? formatExactUsdc(price) : formatUsdc(back),
		unit: "USDC",
	};
	if (isUnderCent(change)) return [first];
	return [
		first,
		{
			label: gain ? "From the deposit" : "To the seller",
			value: gain ? formatSignedUsdc(change) : formatUsdc(change),
			unit: "USDC",
		},
	];
}

function waitingSteps({ ends, facts }: ForecastResultProps): ForecastStep[] {
	const hasPrice = facts.settledAt !== null;
	return [
		[ends, "The round ended", "Nobody can buy or change anything."],
		[
			"Now",
			hasPrice ? "Waiting for the forecast" : "We wait for the price",
			hasPrice
				? "The end price is in. The forecast is still sealed."
				: "The first Pyth price after the end counts.",
		],
		[
			"Then",
			"The money goes out",
			"To the buyers and to the seller, straight to their wallets.",
		],
	];
}

function saidAbout({ asset, probability }: FinishedCall) {
	const answer = answerOf(probability);
	return answer
		? `${asset.symbol} ${answer.rises ? "will" : "won’t"} rise, ${answer.sure}% sure.`
		: `No side for ${asset.symbol}.`;
}

function moved({ asset, change }: FinishedCall) {
	if (change === undefined) return "";
	const value = Number(change);
	return `${asset.symbol} ${value === 0 ? "stayed flat" : value > 0 ? `rose ${change}%` : `fell ${change.replace(/^[-−]/, "")}%`}. `;
}

/** How the money moved. A forecast that was never opened is settled only when the time to open it is over. */
function lastStep(
	{ ends, revealDeadline, facts, sold }: ForecastResultProps,
	{ ending, price, back, change }: Settlement,
	seller: string,
): ForecastStep {
	if (ending === "cancelled")
		return [
			ends,
			"There was no price",
			"Pyth published none in six hours, so everybody got their money back.",
		];
	const when = ending === "neverOpened" ? revealDeadline : ends;
	const hidden = ending === "neverOpened";
	if (isUnderCent(change))
		return [when, "The price came back", "Nobody won or lost."];
	const reason = hidden
		? `${seller} did not open it for everybody, so it counts as the worst one. `
		: (facts.calls ?? []).map(moved).join("");
	const amount = formatUsdc(change);
	if (sold === 0)
		return [
			when,
			change > 0n
				? `A buyer would have got ${formatUsdc(back)}`
				: `A copy would have earned ${amount}`,
			reason,
		];
	return change > 0n
		? [
				when,
				`Buyers got ${formatUsdc(back)} back`,
				`${reason}${formatExactUsdc(price)} was the price, ${amount} came from the seller’s deposit.`,
			]
		: [
				when,
				`${seller} earned ${amount}`,
				`${reason}The other ${formatUsdc(back)} came back.`,
			];
}

function finishedSteps(
	props: ForecastResultProps,
	result: Settlement,
	seller: string,
): ForecastStep[] {
	const { starts, sold, facts } = props;
	const price = formatExactUsdc(result.price);
	return [
		sold === 0
			? [`Before ${starts}`, `A copy cost ${price}`, "Nobody bought one."]
			: [
					`Before ${starts}`,
					`Buyers paid ${price}`,
					`${seller} had sealed the answers and left a deposit.`,
				],
		facts.calls && sold > 0
			? [
					starts,
					"Buyers read the answers",
					facts.calls.map(saidAbout).join(" "),
				]
			: [
					starts,
					"The round started",
					facts.calls
						? facts.calls.map(saidAbout).join(" ")
						: "Only buyers could open a copy. Nobody else could see the answers.",
				],
		lastStep(props, result, seller),
	];
}

function OneCopy({
	props,
	result: { ending, price, back, change },
	waiting,
}: {
	props: ForecastResultProps;
	result: Settlement;
	waiting: boolean;
}) {
	const { seller, transactionUrl, onOtherSellers, onSameSeller } = props;
	const items = [
		{
			label: waiting ? "Price of a copy" : "Price",
			value: `${formatExactUsdc(price)} USDC`,
		},
	];
	if (!waiting) {
		items.push({ label: "Came back", value: `${formatUsdc(back)} USDC` });
		if (!isUnderCent(change))
			items.push({
				label: change > 0n ? "Extra from the deposit" : "The seller earned",
				value: `${formatUsdc(change)} USDC`,
			});
	}
	return (
		<Card>
			<Heading level={3}>One copy</Heading>
			<KeyValueList items={items} />
			{waiting || ending === "wrong" || ending === "neverOpened" ? (
				<Button onClick={onOtherSellers}>See what’s on sale</Button>
			) : (
				<Button onClick={onSameSeller}>
					Next forecast from {seller.name ?? "this seller"}
				</Button>
			)}
			{!waiting && transactionUrl && (
				<Link href={transactionUrl} className="text-sm">
					See the payment on Base Sepolia
				</Link>
			)}
		</Card>
	);
}

function markOf(status: ResultText["status"]) {
	return {
		win: "✕",
		half: "◐",
		paid: "✓",
		never: "▣",
		cancelled: "⊘",
		waiting: "◷",
	}[status];
}

/** A round that is over, as everybody sees it: what the seller said and what became of one copy. */
export function ForecastResult(props: ForecastResultProps) {
	const { facts, assets, seller, price, starts, ends } = props;
	const ending = endingOf(facts);
	if (!ending) return null;
	const result: Settlement = {
		ending,
		price,
		back: buyerPayout(facts, price),
		change: -sellerGain(facts, price),
	};
	const name = seller.name ?? "The seller";
	const text = resultText(ending, {
		...props,
		seller: name,
		calls: facts.calls,
		mostBack: returnLimits(price).neverOpened,
		question: forecastQuestion(assets, starts, ends),
	});
	const waiting = text.status === "waiting";
	const steps = (
		<ForecastSteps
			steps={waiting ? waitingSteps(props) : finishedSteps(props, result, name)}
			current={waiting ? 1 : 3}
		/>
	);
	const note = {
		address: seller.address,
		coupons: coupons(result),
		torn: !isUnderCent(result.change) && result.change > 0n,
	};
	return (
		<section
			aria-label={text.label}
			className="grid min-w-0 gap-8 wrap-anywhere"
		>
			<div className="grid justify-items-start gap-2">
				<Button
					variant="link"
					size="sm"
					className="px-0"
					onClick={props.onFinishedRounds}
				>
					<span aria-hidden="true">←</span> Finished rounds
				</Button>
				<p
					className={cn(
						"mb-1 inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-[15px] font-semibold",
						pillStyles[text.status],
					)}
				>
					<span aria-hidden="true">{markOf(text.status)}</span>
					{text.label}
				</p>
				<Heading level={3} size="lg">
					{text.title}
				</Heading>
				<p className="text-ink-soft">{text.description}</p>
			</div>
			<ForecastColumns
				main={
					waiting ? (
						steps
					) : facts.calls && ending !== "cancelled" ? (
						<LargeBanknote
							{...note}
							state="opened"
							faces={facts.calls.map(noteFace)}
						/>
					) : (
						<LargeBanknote
							{...note}
							state={ending === "cancelled" ? "cancelled" : "never"}
							assets={assets}
						/>
					)
				}
				more={waiting ? null : steps}
				side={<OneCopy props={props} result={result} waiting={waiting} />}
			/>
		</section>
	);
}
