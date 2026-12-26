import {
	answerOf,
	type BuyerEnding,
	buyerEnding,
	buyerPayout,
	type DealFacts,
	depositFor,
	formatExactUsdc,
	formatSignedUsdc,
	formatUsdc,
	isUnderCent,
	returnLimits,
	type SellerEnding,
	sellerEnding,
	sellerGain,
	sellerPayout,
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
import { pillStyles, resultText } from "./result-text";

type FinishedCall = OpenedCall & { endedHigher: boolean };
export type ForecastResultProps = {
	side: "buyer" | "visitor" | "seller";
	/** Calls stay null until the public reveal. Assets are public even in a cancelled round. */
	facts: Omit<DealFacts, "calls"> & { calls: readonly FinishedCall[] | null };
	assets?: readonly Asset[];
	round?: number;
	seller: { address: string; name?: string };
	price: bigint;
	sold: number;
	copies: number;
	starts: string;
	ends: string;
	revealDeadline: string;
	voidAfter: string;
	claim?: { claimed: boolean; amount: bigint | null; transactionUrl?: string };
	onOtherSellers: () => void;
	onSameSeller: () => void;
	onMakeForecast: () => void;
	onDeals: () => void;
	onFinishedRounds?: () => void;
};

type Settlement = {
	ending: BuyerEnding | SellerEnding;
	paid: bigint;
	back: bigint;
	change: bigint;
};

function settlement({
	side,
	price,
	copies,
	sold,
	facts,
}: ForecastResultProps): Settlement | null {
	if (side === "seller") {
		const ending = sellerEnding(facts, price, sold);
		return (
			ending && {
				ending,
				paid: depositFor(price, copies),
				back: sellerPayout(facts, price, { sold, copies }),
				change: sellerGain(facts, price, sold),
			}
		);
	}
	const ending = buyerEnding(facts);
	const back = buyerPayout(facts, price);
	return (
		ending && {
			ending,
			paid: price,
			back,
			change: -sellerGain(facts, price, 1),
		}
	);
}

function coupons(
	{ paid, back, change }: Settlement,
	own: boolean,
): NoteCoupon[] {
	const gain = change > 0n && !isUnderCent(change);
	const first = {
		label: gain ? (own ? "Deposit, back" : "Price, back") : "Came back",
		value: gain ? formatExactUsdc(paid) : formatUsdc(back),
		unit: "USDC",
	};
	if (isUnderCent(change)) return [first];
	return [
		first,
		{
			label: gain
				? own
					? "Earned"
					: "From the deposit"
				: own
					? "To the buyers"
					: "To the seller",
			value: gain ? formatSignedUsdc(change) : formatUsdc(change),
			unit: "USDC",
		},
	];
}

function history(
	props: ForecastResultProps,
	result: Settlement,
	waiting: boolean,
): ForecastStep[] {
	const { side, starts, ends, sold, copies, price, facts } = props;
	const { ending, paid, back, change } = result;
	const own = side === "seller",
		visitor = side === "visitor";
	const seller = props.seller.name ?? "The seller";
	if (waiting) {
		const revealedPrice = facts.settledAt !== null;
		return [
			[ends, "The round ended", "Nobody can buy or change anything."],
			[
				"Now",
				revealedPrice ? "Waiting for the forecast" : "We wait for the price",
				revealedPrice
					? "The end price is in. The forecast is still sealed."
					: "The first Pyth price after the end counts.",
			],
			[
				"Then",
				"The money comes",
				visitor
					? "Buyers get their money in their wallets."
					: "It goes to your wallet automatically.",
			],
		];
	}
	const who = visitor ? "Buyers" : "You";
	const first: ForecastStep = own
		? [
				`Before ${starts}`,
				"You sealed a forecast",
				`${copies} ${copies === 1 ? "copy" : "copies"} on sale for ${formatExactUsdc(price)} USDC each. You put in ${formatExactUsdc(paid)} USDC.`,
			]
		: [
				`Before ${starts}`,
				`${who} paid ${formatExactUsdc(price)}`,
				`${seller} sealed the forecast and left a deposit.`,
			];
	const answers = facts.calls
		?.map(({ asset, probability }) => {
			const answer = answerOf(probability);
			return answer
				? `${asset.symbol} ${answer.rises ? "will" : "won’t"} rise, ${answer.sure}% sure.`
				: `${asset.symbol} was skipped.`;
		})
		.join(" ");
	const second: ForecastStep =
		ending === "nobodyBought"
			? [starts, "Nobody bought it", "There was nothing to win or lose."]
			: ending === "neverOpened"
				? [
						starts,
						"The forecast stayed sealed",
						own
							? "Your answers never became public."
							: `${seller} never made the answers public.`,
					]
				: [
						starts,
						own
							? `${sold} ${sold === 1 ? "buyer" : "buyers"} bought it`
							: `${who} could read the answers`,
						answers ?? "Only buyers could open their copy.",
					];
	const movement =
		facts.calls
			?.map(({ asset, change }) =>
				change === undefined
					? ""
					: `${asset.symbol} ${Number(change) === 0 ? "stayed flat" : Number(change) > 0 ? `rose ${change}%` : `fell ${change.slice(1)}%`}. `,
			)
			.join("") ?? "";
	const amount = formatUsdc(change);
	const final: ForecastStep =
		ending === "cancelled"
			? [
					ends,
					"There was no end price",
					"Pyth published no price in six hours. Everyone got their money back.",
				]
			: isUnderCent(change)
				? [
						ends,
						own ? "The deposit came back" : "The price came back",
						"Nobody won or lost.",
					]
				: own
					? [
							ends,
							change > 0n ? "You earned money" : "The buyers were paid",
							change > 0n
								? `${amount} USDC came from the buyers. Your deposit came back.`
								: `${amount} USDC went to the buyers from your deposit.`,
						]
					: [
							ends,
							change > 0n
								? `${who} got ${formatUsdc(back)} back`
								: `${seller} earned ${amount}`,
							`${ending === "neverOpened" ? "A hidden forecast counts as the worst one. " : movement}${change > 0n ? `${amount} came from the seller’s deposit.` : `The other ${formatUsdc(back)} came back.`}`,
						];
	return [first, second, final];
}

function Money({
	props,
	result,
	waiting,
}: {
	props: ForecastResultProps;
	result: Settlement;
	waiting: boolean;
}) {
	const { side, seller, claim, onMakeForecast, onOtherSellers, onSameSeller } =
		props;
	const { ending, paid, back, change } = result;
	const own = side === "seller",
		visitor = side === "visitor";
	const items = [
		{
			label: own ? "Deposit" : waiting && !visitor ? "You paid" : "Price",
			value: `${formatExactUsdc(paid)} USDC`,
		},
	];
	if (!waiting) {
		items.push(
			{ label: "Came back", value: `${formatUsdc(back)} USDC` },
			{
				label:
					own || isUnderCent(change)
						? "Result"
						: change > 0n
							? "Extra from the deposit"
							: "The seller earned",
				value: `${own ? formatSignedUsdc(change) : formatUsdc(change)} USDC`,
			},
		);
	}
	return (
		<Card>
			<Heading level={3}>{visitor ? "One copy" : "Your money"}</Heading>
			<KeyValueList items={items} />
			{!waiting && !visitor && claim && (
				<p className="text-sm">
					{formatUsdc(claim.amount ?? back)} USDC is{" "}
					{claim.claimed ? "in your wallet" : "on its way to your wallet"}
				</p>
			)}
			{waiting || (!own && (ending === "wrong" || ending === "neverOpened")) ? (
				<Button onClick={onOtherSellers}>See what’s on sale</Button>
			) : own ? (
				<Button onClick={onMakeForecast}>Make the next forecast</Button>
			) : (
				<Button onClick={onSameSeller}>
					Next forecast from {seller.name ?? "this seller"}
				</Button>
			)}
			{!waiting && !visitor && claim?.claimed && claim.transactionUrl && (
				<Link href={claim.transactionUrl} className="text-sm">
					See the payment on Base Sepolia
				</Link>
			)}
		</Card>
	);
}

export function ForecastResult(props: ForecastResultProps) {
	const result = settlement(props);
	if (!result) return null;
	const { side, facts, seller, price, starts, ends } = props;
	const { ending, change } = result;
	const own = side === "seller",
		visitor = side === "visitor";
	const assets = props.assets ?? facts.calls?.map((call) => call.asset) ?? [];
	const text = resultText(ending, {
		...props,
		...result,
		seller: seller.name ?? "The seller",
		calls: facts.calls,
		mostBack: returnLimits(price).neverOpened,
		question: forecastQuestion(assets, starts, ends),
	});
	const waiting = text.status === "waiting";
	const steps = (
		<ForecastSteps
			steps={history(props, result, waiting)}
			current={waiting ? 1 : 3}
		/>
	);
	const note = {
		address: seller.address,
		coupons: coupons(result, own),
		torn: !isUnderCent(change) && (own ? change < 0n : change > 0n),
	};
	const mark = waiting
		? "◷"
		: ending === "neverOpened"
			? "▣"
			: text.status === "cancelled"
				? "⊘"
				: text.status === "half"
					? "◐"
					: text.status === "win" || text.status === "lose"
						? "✕"
						: "✓";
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
					onClick={
						visitor
							? (props.onFinishedRounds ?? props.onOtherSellers)
							: props.onDeals
					}
				>
					<span aria-hidden="true">←</span>
					{visitor ? "Finished rounds" : "My deals"}
				</Button>
				<p
					className={cn(
						"mb-1 inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-[15px] font-semibold",
						pillStyles[text.status],
					)}
				>
					<span aria-hidden="true">{mark}</span>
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
					) : ending === "cancelled" ? (
						<LargeBanknote {...note} state="cancelled" assets={assets} />
					) : facts.calls && ending !== "neverOpened" ? (
						<LargeBanknote
							{...note}
							state="opened"
							faces={facts.calls.map(noteFace)}
						/>
					) : (
						<LargeBanknote
							{...note}
							state={ending === "neverOpened" ? "never" : "sealed"}
							assets={assets}
						/>
					)
				}
				more={waiting ? null : steps}
				side={<Money props={props} result={result} waiting={waiting} />}
			/>
		</section>
	);
}
