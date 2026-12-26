import {
	answerOf,
	buyerEnding,
	buyerPayout,
	type DealFacts,
	depositFor,
	ForecastTimeline,
	formatExactUsdc,
	formatSignedUsdc,
	formatUsdc,
	isUnderCent,
	PayoutBreakdown,
	returnLimits,
	sellerEnding,
	sellerGain,
	sellerPayout,
} from "#/features/forecast";
import {
	Banknote,
	type BanknoteProps,
	ResultBanner,
} from "#/widgets/banknotes";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Link } from "@/components/ui/link";
import { ForecastNotes, type OpenedCall } from "./forecast-note";
import { buyerText, sellerText } from "./result-text";

type FinishedCall = OpenedCall & { endedHigher: boolean };

export type ForecastResultProps = {
	/** `visitor` did not buy: the page says the same about "each buyer". */
	side: "buyer" | "visitor" | "seller";
	/** `calls` stay null until the forecast is opened for everybody. The ending follows from these facts. */
	facts: Omit<DealFacts, "calls"> & { calls: readonly FinishedCall[] | null };
	seller: { address: string; name?: string };
	price: bigint;
	/** Copies sold and on sale. Only the seller's page uses them. */
	sold: number;
	copies: number;
	/** Times as the page shows them, such as "14:00". */
	starts: string;
	ends: string;
	revealDeadline: string;
	voidAfter: string;
	/** The claim of this wallet. `amount` can be null for a few seconds: then the computed one is shown. */
	claim?: { claimed: boolean; amount: bigint | null; transactionUrl?: string };
	onOtherSellers: () => void;
	onSameSeller: () => void;
	onMakeForecast: () => void;
	onDeals: () => void;
};

/** How a deal ended. Nothing before the round is over. */
export function ForecastResult(props: ForecastResultProps) {
	const { side, facts, seller, price, sold, copies } = props;
	const isSeller = side === "seller";
	const deposit = depositFor(price, copies);
	const paidIn = isSeller ? deposit : price;
	const back = isSeller
		? sellerPayout(facts, price, { sold, copies })
		: buyerPayout(facts, price);
	const ending = isSeller
		? sellerEnding(facts, price, sold)
		: buyerEnding(facts);
	if (ending === null) return null;
	const text = isSeller
		? sellerText(sellerEnding(facts, price, sold) ?? "counting", {
				...props,
				deposit,
				gain: sellerGain(facts, price, sold),
				calls: facts.calls,
			})
		: buyerText(buyerEnding(facts) ?? "counting", {
				...props,
				back,
				calls: facts.calls,
				seller: seller.name ?? "The seller",
				isVisitor: side === "visitor",
				mostBack: returnLimits(price).neverOpened,
			});
	const isWaiting = text.status === "waiting";
	const timeline = <ForecastTimeline {...facts} {...props} />;
	return (
		<div className="grid min-w-0 gap-6">
			<ResultBanner {...text}>
				{isWaiting ? (
					<Card>{timeline}</Card>
				) : (
					<ResultNote
						{...{ side, facts, back, paidIn }}
						address={seller.address}
						status={text.status}
						isCancelled={ending === "cancelled"}
					/>
				)}
			</ResultBanner>
			{isWaiting ? null : (
				<div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
					<div className="grid min-w-0 gap-8">
						<PayoutBreakdown
							{...(isSeller
								? { side: "seller", deposit, back }
								: { side, price, back })}
						/>
						{facts.calls && ending !== "cancelled" ? (
							<ForecastNotes
								title={
									isSeller
										? "Your answers"
										: `What ${seller.name ?? "the seller"} said`
								}
								address={seller.address}
								calls={facts.calls}
							/>
						) : (
							timeline
						)}
					</div>
					<NextSteps {...props} ending={ending} back={back} />
				</div>
			)}
		</div>
	);
}

function ResultNote({
	side,
	facts,
	address,
	status,
	isCancelled,
	back,
	paidIn,
}: Pick<ForecastResultProps, "side" | "facts"> & {
	address: string;
	status: ReturnType<typeof buyerText>["status"];
	isCancelled: boolean;
	back: bigint;
	paidIn: bigint;
}) {
	const change = back - paidIn;
	const isSeller = side === "seller";
	const isEven = isUnderCent(change);
	// More than the price came back: the note is the price and the stub is the rest.
	const isWon = !isSeller && change > 0n && !isEven;
	const paid = {
		address,
		label: isSeller
			? "Deposit"
			: isWon
				? side === "buyer"
					? "Your price"
					: "The price"
				: "Came back",
		caption: isSeller
			? `${formatUsdc(back)} came back`
			: isWon
				? "all of it came back"
				: `of ${formatExactUsdc(paidIn)} paid`,
	};
	const value = isSeller || isWon ? formatExactUsdc(paidIn) : formatUsdc(back);
	const stub = {
		amount: formatSignedUsdc(change),
		caption: isEven
			? "won or lost"
			: isSeller
				? change > 0n
					? "from the buyers"
					: "to the buyers"
				: change > 0n
					? "from the seller’s deposit"
					: "went to the seller",
	};
	const levels = (facts.calls ?? []).map(
		({ probability }) => answerOf(probability)?.sure ?? 50,
	);
	const note: BanknoteProps = isCancelled
		? { ...paid, state: "cancelled", value, stub }
		: status === "never"
			? {
					address,
					state: "never",
					label: "The forecast",
					caption: "stayed hidden",
					stub,
				}
			: levels.length === 0
				? { ...paid, state: "sealed", stub }
				: {
						...paid,
						state: "opened",
						confidence: Math.max(...levels),
						value,
						stub,
						outcome:
							status === "win" || status === "lose"
								? "missed"
								: status === "paid" || status === "earn"
									? "held"
									: "mixed",
					};
	return <Banknote {...note} />;
}

function NextSteps({
	side,
	ending,
	back,
	claim,
	seller,
	onOtherSellers,
	onSameSeller,
	onMakeForecast,
	onDeals,
}: ForecastResultProps & { ending: string; back: bigint }) {
	return (
		<Card>
			{claim && side !== "visitor" ? (
				<p className="font-semibold">
					{formatUsdc(claim.amount ?? back)} USDC is{" "}
					{claim.claimed ? "in your wallet" : "on its way to your wallet"}
				</p>
			) : null}
			{side === "seller" ? (
				<Button onClick={onMakeForecast}>Make the next forecast</Button>
			) : ending === "wrong" || ending === "neverOpened" ? (
				<Button onClick={onOtherSellers}>Find a better seller</Button>
			) : (
				<Button onClick={onSameSeller}>
					Next forecast from {seller.name ?? "this seller"}
				</Button>
			)}
			{side === "visitor" ? null : (
				<Button variant="secondary" onClick={onDeals}>
					All my deals
				</Button>
			)}
			{claim?.claimed && claim.transactionUrl ? (
				<Link href={claim.transactionUrl} className="text-sm">
					See the payment on Base Sepolia
				</Link>
			) : null}
		</Card>
	);
}
