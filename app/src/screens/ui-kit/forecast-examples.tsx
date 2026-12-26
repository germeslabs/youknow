"use client";

import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import {
	answerOf,
	DealSummary,
	ForecastStatus,
	type ForecastStatusName,
	ForecastTimeline,
	PayoutCalculator,
	PurchaseCard,
	type PurchaseCardProps,
	usdc,
} from "#/features/forecast";
import { AppNavigation } from "#/widgets/application-shell";
import {
	ForecastMaker,
	ForecastNotes,
	type ForecastOffer,
	ForecastResult,
	type ForecastResultProps,
	SealedForecast,
} from "#/widgets/forecast";
import { TransactionStatus } from "#/widgets/wallet-transactions";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { NativeSelect } from "@/components/ui/native-select";
import { SectionHeader } from "@/components/ui/section-header";
import { Toast } from "@/components/ui/toast";
import { Example } from "./example";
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

/** A stage change removes the previous action, including the button that opened the payment dialog. */
function useStageFocus(stage: string) {
	const previous = useRef(stage);
	const action = useRef<HTMLButtonElement>(null);
	const firstChoice = useRef<HTMLSelectElement>(null);
	useEffect(() => {
		if (previous.current === stage) return;
		previous.current = stage;
		(action.current ?? firstChoice.current)?.focus();
	}, [stage]);
	return { action, firstChoice };
}

function Choice<Value extends string>({
	ref,
	label,
	options,
	value,
	onChange,
}: {
	ref?: Ref<HTMLSelectElement>;
	label: string;
	options: readonly Value[];
	value: Value;
	onChange: (value: Value) => void;
}) {
	return (
		<FormField label={label} className="min-w-0 flex-1 basis-48">
			<NativeSelect
				ref={ref}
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

/** A page with the forecast on the left and the next action on the right. On a phone `more` comes last. */
function Columns({
	main,
	side,
	more,
}: {
	main: ReactNode;
	side: ReactNode;
	more?: ReactNode;
}) {
	return (
		<div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr]">
			<div className="grid min-w-0 gap-8">{main}</div>
			<div className="grid min-w-0 gap-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
				{side}
			</div>
			{more}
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
	const focus = useStageFocus(stage);
	const { price, assets, ...sealed } = sealedForecast;
	const offer: Partial<PurchaseCardProps> = offers[offerName];
	const isPaying = payment.step === "sending";
	const calls = stage === "open" ? openForecastStub() : null;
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
			controls={<ForecastStatus status={status} />}
		>
			<DemoControls>
				{stage === "sale" ? (
					<>
						<Choice
							ref={focus.firstChoice}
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
							<Button
								ref={focus.action}
								size="sm"
								onClick={() => setStage("ready")}
							>
								Demo: the round starts
							</Button>
						) : null}
						{stage === "open" ? (
							<Button
								ref={focus.action}
								size="sm"
								onClick={() => setStage("over")}
							>
								Demo: the round ends
							</Button>
						) : null}
						<Button
							ref={stage === "over" ? focus.action : undefined}
							size="sm"
							variant="secondary"
							onClick={() => setStage("sale")}
						>
							Start over
						</Button>
					</>
				)}
			</DemoControls>
			{stage === "over" ? (
				<Result name="Both wrong" side="buyer" onNotice={onNotice} />
			) : (
				<Columns
					main={
						calls ? (
							<ForecastNotes
								title="The forecast is open"
								address={seller.address}
								calls={calls}
							/>
						) : (
							<SealedForecast
								{...sealed}
								price={price}
								opens={
									stage === "ready"
										? "Ready to open"
										: `Opens at ${times.starts}`
								}
							/>
						)
					}
					more={
						stage === "sale" ? (
							<PayoutCalculator price={price} coins={assets.length} />
						) : null
					}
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
									openButtonRef={focus.action}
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
							<section className="grid gap-4">
								<SectionHeader level={3} title="What happens when" />
								<ForecastTimeline
									phase={
										stage === "sale" || stage === "bought" ? "open" : "live"
									}
									entry="sealed"
									side="buyer"
									{...times}
								/>
							</section>
						</>
					}
				/>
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
	const focus = useStageFocus(stage);
	const assets = rounds[roundName];
	const isSending = payment.step === "sending";
	const sold = offer ? Math.ceil(offer.copies * 0.6) : 0;
	const calls =
		offer?.probabilities
			.map((probability, index) => ({
				asset: assets[index] ?? { symbol: "?" },
				probability,
				endedHigher: null,
			}))
			.filter(({ probability }) => answerOf(probability)) ?? [];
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
							ref={focus.firstChoice}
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
							<Button
								ref={focus.action}
								size="sm"
								onClick={() => setStage("live")}
							>
								Demo: start the round
							</Button>
						) : null}
						{stage === "live" ? (
							<>
								<Button
									ref={focus.action}
									size="sm"
									onClick={() => setStage("right")}
								>
									Demo: end with right answers
								</Button>
								<Button size="sm" onClick={() => setStage("wrong")}>
									Demo: end with wrong answers
								</Button>
							</>
						) : null}
						<Button
							ref={
								stage === "right" || stage === "wrong"
									? focus.action
									: undefined
							}
							size="sm"
							variant="secondary"
							onClick={restart}
						>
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
				<Columns
					main={
						<>
							<SectionHeader
								title={
									stage === "selling"
										? "Your forecast is on sale"
										: "Buyers are reading your forecast"
								}
								description={`${times.starts} to ${times.ends}`}
							/>
							<SealedForecast
								address={wallet}
								label="Round 14"
								price={offer.price}
								opens={
									stage === "selling"
										? `Opens at ${times.starts}`
										: `Round ends at ${times.ends}`
								}
								copies={{ sold, total: offer.copies }}
							/>
							<ForecastNotes
								title="Your answers"
								address={wallet}
								calls={calls}
								hint={
									stage === "selling" ? "Only you see them now." : undefined
								}
							/>
						</>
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
			) : (
				<ForecastResult
					{...resultActions(onNotice)}
					{...times}
					side="seller"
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
					onChange={setName}
				/>
				<Choice
					label="Who looks at it"
					options={keys(sides)}
					value={sideName}
					onChange={setSide}
				/>
				<Choice
					label="Money"
					options={["Paid", "On its way"]}
					value={claim}
					onChange={setClaim}
				/>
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
