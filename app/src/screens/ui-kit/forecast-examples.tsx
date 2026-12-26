"use client";

import { type ReactNode, useEffect, useState } from "react";
import {
	DealSummary,
	ForecastStatus,
	type ForecastStatusName,
	ForecastTimeline,
	PurchaseCard,
	type PurchaseCardProps,
	usdc,
} from "#/features/forecast";
import { AppNavigation } from "#/widgets/application-shell";
import { LargeBanknote } from "#/widgets/banknotes";
import {
	ForecastColumns,
	ForecastMaker,
	type ForecastOffer,
	ForecastResult,
	type ForecastResultProps,
	forecastQuestion,
	noteFace,
	SealedForecast,
} from "#/widgets/forecast";
import { TransactionStatus } from "#/widgets/wallet-transactions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Countdown, formatDuration } from "@/components/ui/countdown";
import { FormField } from "@/components/ui/form-field";
import { Heading } from "@/components/ui/heading";
import { NativeSelect } from "@/components/ui/native-select";
import { SectionHeader } from "@/components/ui/section-header";
import { Toast } from "@/components/ui/toast";
import { Example } from "./example";
import { ForecastDetails, type PastRound } from "./forecast-details";
import {
	type EndingName,
	endings,
	openedFacts,
	openForecastStub,
	type RoundName,
	rounds,
	sealedForecast,
	seller,
	times,
	wallet,
} from "./forecast-example-data";
import { type PaymentStep, PaymentWindow } from "./forecast-payment";

const START_IN = 12 * 60 + 41;
const END_IN = 47 * 60;

/** Seconds since the page was opened. It starts again before the demo round would start by itself. */
function useElapsed() {
	const [elapsed, setElapsed] = useState(0);
	useEffect(() => {
		const timer = setInterval(
			() => setElapsed((seconds) => (seconds + 1) % (10 * 60)),
			1000,
		);
		return () => clearInterval(timer);
	}, []);
	return elapsed;
}

function Choice<Value extends string>({
	label,
	options,
	value,
	onChange,
}: {
	label: string;
	options: readonly Value[];
	value: Value;
	onChange: (value: Value) => void;
}) {
	return (
		<FormField label={label} className="min-w-0 flex-1 basis-48">
			<NativeSelect
				value={value}
				onChange={(event) => onChange(event.target.value as Value)}
			>
				{options.map((option) => (
					<option key={option}>{option}</option>
				))}
			</NativeSelect>
		</FormField>
	);
}

function keys<Key extends string>(record: Record<Key, unknown>) {
	return Object.keys(record) as Key[];
}

/** Buttons that move the demo. They are not a part of the site. */
function DemoControls({ children }: { children: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-wrap items-end gap-3 border-b border-dashed border-line pb-5">
			{children}
		</div>
	);
}

const balances = {
	"Not connected": null,
	"20 USDC": usdc(20),
	"1 USDC": usdc(1),
};
type BalanceName = keyof typeof balances;

/** The wallet and the payment window of one demo. */
function useDemoPayment() {
	const [balanceName, setBalance] = useState<BalanceName>("20 USDC");
	const [step, setStep] = useState<PaymentStep | null>(null);
	const [isRejected, setRejected] = useState(false);
	return {
		balanceName,
		setBalance,
		balance: balances[balanceName],
		step,
		setStep: (next: PaymentStep | null) => {
			if (next) setRejected(false);
			setStep(next);
		},
		isRejected,
		reject: () => setRejected(true),
	};
}

const market = "This link leads to the market.";
const offers = {
	"On sale": {},
	"Sold out": { copiesLeft: 0 },
	"Sales closed": { salesCloseIn: 0 },
	"Not for sale": { blocked: "notForSale" },
	"Old data": { blocked: "oldData" },
} satisfies Record<string, Partial<PurchaseCardProps>>;
type OfferName = keyof typeof offers;

const buyerStatus = {
	sale: "onSale",
	running: "salesClosed",
	bought: "bought",
	ready: "ready",
	open: "open",
	over: "finished",
} as const satisfies Record<string, ForecastStatusName>;

export function BuyerExample({
	onNotice,
}: {
	onNotice: (text: string) => void;
}) {
	const elapsed = useElapsed();
	const payment = useDemoPayment();
	const [offerName, setOffer] = useState<OfferName>("On sale");
	const [stage, setStage] = useState<keyof typeof buyerStatus>("sale");
	const [past, setPast] = useState<PastRound | null>(null);
	const { price, assets, ...sealed } = sealedForecast;
	const offer: Partial<PurchaseCardProps> = offers[offerName];
	const isPaying = payment.step === "sending";
	const calls = stage === "open" ? openForecastStub() : null;
	const running = stage === "running";
	const coupon = running
		? { label: "Public at", value: times.ends, unit: "for everybody" }
		: stage === "ready"
			? { label: "Your copy is", value: "Ready" }
			: stage === "bought"
				? { label: "Opens in", value: formatDuration(START_IN - elapsed) }
				: { label: "Opens at", value: times.starts, unit: "for buyers" };
	const status =
		stage !== "sale" || offerName === "On sale" || offerName === "Old data"
			? buyerStatus[stage]
			: offerName === "Sold out"
				? "soldOut"
				: "salesClosed";
	return (
		<Example
			number="01"
			title="Buy a forecast"
			controls={<ForecastStatus status={past ? "finished" : status} />}
		>
			<DemoControls>
				{past ? (
					<Button size="sm" onClick={() => setPast(null)}>
						Back to the forecast
					</Button>
				) : stage === "sale" ? (
					<>
						<Button
							size="sm"
							variant="secondary"
							onClick={() => setStage("running")}
						>
							Demo: running without a purchase
						</Button>
						<Choice
							label="Offer"
							options={keys(offers)}
							value={offerName}
							onChange={setOffer}
						/>
						<Choice
							label="Wallet"
							options={keys(balances)}
							value={payment.balanceName}
							onChange={payment.setBalance}
						/>
					</>
				) : (
					<>
						{stage === "bought" ? (
							<Button size="sm" onClick={() => setStage("ready")}>
								Demo: the round starts
							</Button>
						) : null}
						{stage === "open" ? (
							<Button size="sm" onClick={() => setStage("over")}>
								Demo: the round ends
							</Button>
						) : null}
						<Button
							size="sm"
							variant="secondary"
							onClick={() => setStage("sale")}
						>
							Start over
						</Button>
					</>
				)}
			</DemoControls>
			{past ? (
				<ForecastResult
					{...resultActions(onNotice)}
					{...times}
					round={past.round}
					starts={`${past.round}:00`}
					ends={`${past.round}:55`}
					price={price}
					side="visitor"
					facts={past.facts}
					assets={assets}
					seller={seller}
					copies={5}
					sold={3}
					onFinishedRounds={() => setPast(null)}
					onSameSeller={() => setPast(null)}
				/>
			) : stage === "over" ? (
				<Result name="Both wrong" side="buyer" onNotice={onNotice} />
			) : (
				<>
					<header className="grid justify-items-start gap-2">
						<Button
							variant="link"
							size="sm"
							className="px-0"
							onClick={() => onNotice(market)}
						>
							← Market
						</Button>
						<Heading level={3} size="lg">
							{stage === "sale" || running
								? forecastQuestion(assets, times.starts, times.ends)
								: stage === "bought"
									? "You bought it"
									: stage === "ready"
										? "Your forecast is ready"
										: "The forecast is open"}
						</Heading>
						<p className="text-ink-soft">
							{running
								? seller.name +
									"’s answers become public at " +
									times.ends +
									". Until then only buyers see them."
								: stage === "sale"
									? seller.name +
										" has sealed an answer for each coin. Buy a copy and read it at " +
										times.starts +
										"."
									: seller.name +
										"’s forecast for ETH and SOL, " +
										times.starts +
										" to " +
										times.ends}
						</p>
					</header>
					<ForecastColumns
						main={
							calls ? (
								<LargeBanknote
									state="opened"
									address={seller.address}
									faces={calls.map(noteFace)}
									coupons={[{ label: "Round ends at", value: times.ends }]}
								/>
							) : (
								<SealedForecast
									{...sealed}
									assets={assets}
									price={price}
									opens={times.starts}
									coupon={coupon}
								/>
							)
						}
						more={<ForecastDetails stage={stage} onOpen={setPast} />}
						side={
							<>
								{payment.isRejected ? (
									<TransactionStatus
										state="error"
										title="You closed the wallet. Nothing was charged."
									/>
								) : null}
								{stage === "sale" ? (
									<PurchaseCard
										price={price}
										{...times}
										copiesLeft={7}
										salesCloseIn={START_IN - 30 - elapsed}
										balance={payment.balance}
										blocked={isPaying ? "paying" : undefined}
										alternative={{
											seller: "Slowhand",
											price: usdc(2),
											onOpen: () => onNotice("This link leads to Slowhand."),
										}}
										onBuy={() =>
											payment.setStep(
												payment.balance === null ? "wallet" : "check",
											)
										}
										onGetUsdc={() => payment.setStep("funds")}
										onMarket={() => onNotice(market)}
										{...offer}
									/>
								) : null}
								{stage === "bought" ? (
									<DealSummary
										stage="bought"
										price={price}
										{...times}
										secondsLeft={START_IN - elapsed}
										onRemind={() =>
											onNotice("The site makes a calendar file here.")
										}
										onMarket={() => onNotice(market)}
									/>
								) : null}
								{stage === "ready" ? (
									<DealSummary
										stage="ready"
										price={price}
										{...times}
										secondsLeft={END_IN - elapsed}
										onOpen={() => setStage("open")}
									/>
								) : null}
								{calls ? (
									<DealSummary
										stage="open"
										price={price}
										{...times}
										secondsLeft={END_IN - elapsed}
										calls={calls.map(({ probability, change }) => ({
											probability,
											endedHigher: Number(change) > 0,
										}))}
									/>
								) : null}
								{running && (
									<Card>
										<p>Public in</p>
										<Countdown
											className="font-heading text-4xl"
											seconds={END_IN - elapsed}
										/>
										<p className="text-ink-soft">
											Sales closed at {times.starts}. You can still buy the
											forecast for the next hour.
										</p>
										<Button
											onClick={() =>
												onNotice("This link leads to the next forecast.")
											}
										>
											Next forecast from {seller.name}
										</Button>
									</Card>
								)}
							</>
						}
					/>
				</>
			)}
			<PaymentWindow
				kind="purchase"
				step={payment.step}
				amount={price}
				balance={payment.balance}
				onStep={payment.setStep}
				onConnect={() => {
					payment.setBalance("20 USDC");
					payment.setStep("check");
				}}
				onFunds={() => {
					payment.setBalance("20 USDC");
					payment.setStep(null);
				}}
				onReject={payment.reject}
				onDone={() => {
					payment.setStep(null);
					setStage("bought");
				}}
			/>
		</Example>
	);
}

type SaleStage = "making" | "selling" | "live" | "right" | "wrong";

export function SellerExample({
	onNotice,
}: {
	onNotice: (text: string) => void;
}) {
	const elapsed = useElapsed();
	const payment = useDemoPayment();
	const [roundName, setRound] = useState<RoundName>("ETH and SOL");
	const [isLate, setLate] = useState(false);
	const [offer, setOffer] = useState<ForecastOffer | null>(null);
	const [deposit, setDeposit] = useState(usdc(0));
	const [stage, setStage] = useState<SaleStage>("making");
	const assets = rounds[roundName];
	const isSending = payment.step === "sending";
	const sold = offer ? Math.ceil(offer.copies * 0.6) : 0;
	const calls =
		offer?.probabilities.map((probability, index) => ({
			asset: assets[index] ?? { symbol: "?" },
			probability,
			endedHigher: null,
		})) ?? [];
	function restart() {
		setOffer(null);
		setStage("making");
	}
	return (
		<section
			aria-label="Sell a forecast"
			className="grid min-w-0 gap-6 rounded-lg border border-line p-5 sm:p-7"
		>
			<DemoControls>
				{stage === "making" ? (
					<>
						<Choice
							label="Coins of the round"
							options={keys(rounds)}
							value={roundName}
							onChange={setRound}
						/>
						<Choice
							label="Seller’s wallet"
							options={keys(balances)}
							value={payment.balanceName}
							onChange={payment.setBalance}
						/>
						<Button
							size="sm"
							variant="secondary"
							aria-pressed={isLate}
							onClick={() => setLate(!isLate)}
						>
							{isLate ? "Demo: open the sale" : "Demo: close the sale"}
						</Button>
					</>
				) : (
					<>
						{stage === "selling" ? (
							<Button size="sm" onClick={() => setStage("live")}>
								Demo: start the round
							</Button>
						) : null}
						{stage === "live" ? (
							<>
								<Button size="sm" onClick={() => setStage("right")}>
									Demo: end with right answers
								</Button>
								<Button size="sm" onClick={() => setStage("wrong")}>
									Demo: end with wrong answers
								</Button>
							</>
						) : null}
						<Button size="sm" variant="secondary" onClick={restart}>
							Sell again
						</Button>
					</>
				)}
			</DemoControls>
			{payment.isRejected ? (
				<TransactionStatus
					state="error"
					title="You closed the wallet. Nothing was charged."
				/>
			) : null}
			{stage === "making" || !offer ? (
				<ForecastMaker
					key={roundName}
					assets={assets}
					{...times}
					address={payment.balance === null ? null : wallet}
					balance={payment.balance}
					unavailable={
						isSending && offer
							? { sending: offer }
							: isLate
								? "closed"
								: undefined
					}
					onSeal={(next) => {
						setOffer(next);
						setDeposit(next.deposit);
						payment.setStep(payment.balance === null ? "wallet" : "sign");
					}}
					onGetUsdc={(needed) => {
						setDeposit(needed);
						payment.setStep("funds");
					}}
					onMarket={() => onNotice(market)}
				/>
			) : stage === "selling" || stage === "live" ? (
				<>
					<SectionHeader
						title={
							stage === "selling"
								? "Your forecast is on sale"
								: "Buyers are reading your forecast"
						}
						description={`${times.starts} to ${times.ends}`}
					/>
					<ForecastColumns
						main={
							<LargeBanknote
								address={wallet}
								state="opened"
								faces={calls.map((call) => ({
									...noteFace(call),
									detail:
										stage === "selling" ? "Only you see it now" : undefined,
								}))}
								coupons={[
									{ label: "Copies sold", value: `${sold} of ${offer.copies}` },
								]}
							/>
						}
						side={
							<>
								<DealSummary
									{...(stage === "selling"
										? { stage, secondsLeft: START_IN - elapsed }
										: {
												stage: "sold",
												secondsLeft: END_IN - elapsed,
												calls: null,
											})}
									price={offer.price}
									{...times}
									sold={sold}
									copies={offer.copies}
								/>
								<ForecastTimeline
									phase={stage === "selling" ? "open" : "live"}
									entry="sealed"
									side="seller"
									{...times}
								/>
							</>
						}
					/>
				</>
			) : (
				<ForecastResult
					{...resultActions(onNotice)}
					{...times}
					side="seller"
					assets={assets}
					round={14}
					seller={{ address: wallet }}
					price={offer.price}
					copies={offer.copies}
					sold={sold}
					facts={openedFacts(
						offer.probabilities.map((probability, index) => {
							const isHigher = probability > 5000 === (stage === "right");
							return [
								assets[index] ?? { symbol: "?" },
								probability,
								isHigher,
								isHigher ? "0.42" : "-0.42",
							];
						}),
					)}
				/>
			)}
			<PaymentWindow
				kind="deposit"
				step={payment.step}
				amount={deposit}
				balance={payment.balance}
				onStep={payment.setStep}
				onConnect={() => {
					payment.setBalance("20 USDC");
					// The page checks the money again before it asks for a signature.
					payment.setStep(deposit <= usdc(20) ? "sign" : null);
				}}
				onFunds={() => {
					payment.setBalance("20 USDC");
					payment.setStep(null);
				}}
				onReject={payment.reject}
				onDone={() => {
					payment.setStep(null);
					setStage("selling");
				}}
			/>
		</section>
	);
}

function resultActions(onNotice: (text: string) => void) {
	return {
		onOtherSellers: () => onNotice(market),
		onFinishedRounds: () => onNotice("This link leads to finished rounds."),
		onSameSeller: () => onNotice("This link leads to the same seller."),
		onMakeForecast: () => onNotice("This link leads to a new forecast."),
		onDeals: () => onNotice("This link leads to your deals."),
	};
}

function Result({
	name,
	side,
	isClaimed = true,
	onNotice,
}: {
	name: EndingName;
	side: ForecastResultProps["side"];
	isClaimed?: boolean;
	onNotice: (text: string) => void;
}) {
	const ending: { facts: ForecastResultProps["facts"]; sold?: number } =
		endings[name];
	return (
		<ForecastResult
			{...resultActions(onNotice)}
			{...times}
			side={side}
			assets={sealedForecast.assets}
			round={14}
			facts={ending.facts}
			seller={side === "seller" ? { address: wallet } : seller}
			price={side === "seller" ? usdc(2) : sealedForecast.price}
			sold={ending.sold ?? 3}
			copies={5}
			claim={{ claimed: isClaimed, amount: null }}
		/>
	);
}

const sides = {
	"The buyer": "buyer",
	"Somebody who did not buy": "visitor",
	"The seller": "seller",
} as const;

export function EndingsExample({
	onNotice,
}: {
	onNotice: (text: string) => void;
}) {
	const [name, setName] = useState<EndingName>("Both wrong");
	const [sideName, setSide] = useState<keyof typeof sides>("The buyer");
	const [claim, setClaim] = useState<"Paid" | "On its way">("Paid");
	return (
		<Example number="03" title="How a deal ends">
			<DemoControls>
				<Choice
					label="Ending"
					options={keys(endings)}
					value={name}
					onChange={(next) => {
						setName(next);
						if (next === "Nobody bought it") setSide("The seller");
					}}
				/>
				<Choice
					label="Who looks at it"
					options={keys(sides)}
					value={sideName}
					onChange={(next) => {
						setSide(next);
						if (next !== "The seller" && name === "Nobody bought it")
							setName("Both right");
					}}
				/>
				{sides[sideName] !== "visitor" &&
					!["Counting", "Waiting for the seller", "No end price"].includes(
						name,
					) && (
						<Choice
							label="Money"
							options={["Paid", "On its way"]}
							value={claim}
							onChange={setClaim}
						/>
					)}
			</DemoControls>
			<Result
				name={name}
				side={sides[sideName]}
				isClaimed={claim === "Paid"}
				onNotice={onNotice}
			/>
		</Example>
	);
}

const statusNames: readonly ForecastStatusName[] = [
	"onSale",
	"soldOut",
	"salesClosed",
	"bought",
	"ready",
	"open",
	"counting",
	"noPrice",
	"finished",
	"neverOpened",
	"cancelled",
];

export function StatusExample() {
	return (
		<Example number="04" title="States of a forecast">
			<ul className="flex flex-wrap gap-2">
				{statusNames.map((status) => (
					<li key={status}>
						<ForecastStatus status={status} />
					</li>
				))}
			</ul>
		</Example>
	);
}

const hrefs = {
	market: "#market",
	sellers: "#sellers",
	forecast: "#forecast",
	agent: "#agent",
	deals: "#deals",
};

export function ForecastExamples() {
	const [note, setNote] = useState({ id: 0, text: "" });
	const setNotice = (text: string) =>
		setNote(({ id }) => ({ id: id + 1, text }));
	return (
		<>
			<BuyerExample onNotice={setNotice} />
			<SellerExample onNotice={setNotice} />
			<EndingsExample onNotice={setNotice} />
			<StatusExample />
			<Toast noteId={note.id} onDismiss={() => setNotice("")}>
				{note.text}
			</Toast>
			<AppNavigation
				mobile
				current="forecast"
				hrefs={hrefs}
				onNavigate={() => setNotice("The menu does nothing in this demo.")}
			/>
		</>
	);
}
