"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	type Answer,
	CopiesSelector,
	DepositCard,
	depositFor,
	formatExactUsdc,
	formatSignedUsdc,
	formatUsdc,
	PriceSelector,
	probabilityOf,
	saleLimits,
	saleOutlook,
	usdc,
} from "#/features/forecast";
import type { Asset } from "#/features/product-display";
import { LargeBanknote } from "#/widgets/banknotes";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Heading } from "@/components/ui/heading";
import { KeyValueList } from "@/components/ui/key-value-list";
import { SectionHeader } from "@/components/ui/section-header";
import { StepIndicator } from "@/components/ui/step-indicator";
import { AnswerCard } from "./answer-card";

/** What goes on sale: `probabilities` in basis points, in the order of the round's coins. */
export type ForecastOffer = {
	probabilities: number[];
	price: bigint;
	copies: number;
	deposit: bigint;
};

type Step = "answer" | "price" | "check";
const steps: Record<Step, [number: number, name: string]> = {
	answer: [1, "your answer"],
	price: [2, "price"],
	check: [3, "check"],
};

function list(names: readonly string[]) {
	return names.length > 1
		? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
		: names.join("");
}

function copiesText(copies: number) {
	return `${copies} ${copies === 1 ? "copy" : "copies"}`;
}

/** The main button of a step. Always in sight: on a phone it stays above the menu. */
function StepActions({ children }: { children: ReactNode }) {
	return (
		<div className="sticky bottom-[calc(63px+env(safe-area-inset-bottom))] z-3 border-t border-line bg-ground py-3 md:bottom-0">
			{children}
		</div>
	);
}

/** Selling by hand in three steps with one question each: docs/specs/site.md, section 5. */
export function ForecastMaker({
	assets,
	starts,
	ends,
	address,
	balance,
	unavailable,
	onSeal,
	onGetUsdc,
	onMarket,
}: {
	assets: readonly Asset[];
	/** Times as the page shows them, such as "14:00". */
	starts: string;
	ends: string;
	/** Null without a wallet, like the balance: then the wallet is asked for at the end. */
	address: string | null;
	balance: bigint | null;
	/** `closed`: too late for this round. `sending`: what was signed is on its way, so there is no second one. */
	unavailable?: "closed" | { sending: ForecastOffer };
	/** Opens the signature. */
	onSeal: (offer: ForecastOffer) => void;
	/** With the deposit that the wallet cannot pay. */
	onGetUsdc: (deposit: bigint) => void;
	onMarket: () => void;
}) {
	const [step, setStep] = useState<Step>("answer");
	const [answers, setAnswers] = useState<Record<string, Answer | null>>({});
	const [wholePrice, setPrice] = useState<number>(saleLimits.price.start);
	const [copies, setCopies] = useState<number>(saleLimits.copies.start);
	const heading = useRef<HTMLHeadingElement>(null);
	const shownStep = useRef(step);
	useEffect(() => {
		if (shownStep.current === step) return;
		shownStep.current = step;
		heading.current?.focus();
	}, [step]);

	if (unavailable) {
		const sending = unavailable === "closed" ? null : unavailable.sending;
		return (
			<div className="mx-auto grid w-full max-w-[680px] gap-5">
				<SectionHeader
					title={sending ? "Sealing your forecast" : "Too late for this round"}
					description={
						sending
							? "It is on its way and can’t be changed. You don’t need to do anything."
							: "Forecasts close a minute before the start. The market shows the next round."
					}
				/>
				{sending ? (
					<Card>
						<KeyValueList
							items={[
								{
									label: "You sell",
									value: `${copiesText(sending.copies)}, ${formatExactUsdc(sending.price)} USDC each`,
								},
								{
									label: "You put in",
									value: `${formatExactUsdc(sending.deposit)} USDC`,
								},
							]}
						/>
					</Card>
				) : null}
				<Button variant="secondary" onClick={onMarket}>
					Back to the market
				</Button>
			</div>
		);
	}

	const given = assets.map((asset) => answers[asset.symbol] ?? null);
	const answered = assets.filter((asset) => answers[asset.symbol]);
	const skipped = assets.filter((asset) => !answers[asset.symbol]);
	const price = usdc(wholePrice);
	const deposit = depositFor(price, copies);
	const { ifRight, ifWrong } = saleOutlook(given, price, copies);
	const subject =
		answered.length === 1
			? "it is"
			: answered.length === 2
				? "both are"
				: "all are";
	const outlook = [
		{
			label: `If ${subject} right`,
			value: (
				<span className="text-good">{formatSignedUsdc(ifRight)} USDC</span>
			),
		},
		{
			label: `If ${subject} wrong`,
			value: <span className="text-bad">{formatSignedUsdc(ifWrong)} USDC</span>,
		},
	];
	const whenSold =
		copies === 1
			? "This is when the copy is sold."
			: `This is when all ${copies} copies are sold.`;
	const titles: Record<Step, [title: string, description: string]> = {
		answer: [
			"What will the price do?",
			`From ${starts} to ${ends}.${assets.length > 1 ? " One answer is enough." : ""}`,
		],
		price: [
			"Set your price",
			"You sell copies of one sealed forecast. Each buyer gets one copy.",
		],
		check: [
			"Check and seal",
			`For ${starts} to ${ends}. Nobody sees your answer before ${starts}.`,
		],
	};
	const [number, name] = steps[step];
	const [title, description] = titles[step];
	const share = answered.length / assets.length;
	const preview = (
		<LargeBanknote
			address={address ?? "new seller"}
			state={step === "answer" ? "draft" : "opened"}
			faces={assets.map((asset) => ({
				asset,
				answer: answers[asset.symbol] ?? null,
			}))}
			coupons={
				step === "answer"
					? []
					: [
							{
								label: copiesText(copies),
								value: formatExactUsdc(price),
								unit: "USDC each",
							},
						]
			}
		/>
	);
	const money = { deposit, balance, onGetUsdc: () => onGetUsdc(deposit) };

	return (
		<div className="mx-auto grid w-full max-w-[820px] grid-cols-[minmax(0,1fr)] gap-5 [&_button]:scroll-mb-52 [&_input]:scroll-mb-52">
			<div className="grid gap-3">
				<div className="flex items-end justify-between gap-4">
					<StepIndicator
						className="flex-1"
						current={number}
						total={3}
						label={`Step ${number} of 3: ${name}`}
					/>
					{step === "answer" ? null : (
						<Button
							variant="link"
							className="min-h-8 text-sm"
							onClick={() => setStep(step === "check" ? "price" : "answer")}
						>
							Back
						</Button>
					)}
				</div>
				<Heading
					ref={heading}
					size="lg"
					tabIndex={-1}
					className="scroll-mt-24 outline-none"
				>
					{title}
				</Heading>
				<p className="text-ink-soft">{description}</p>
			</div>

			{step === "answer" ? (
				<>
					{preview}
					<div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] sm:gap-4">
						{assets.map((asset) => (
							<AnswerCard
								key={asset.symbol}
								asset={asset}
								answer={answers[asset.symbol] ?? null}
								onChange={(answer) =>
									setAnswers((all) => ({ ...all, [asset.symbol]: answer }))
								}
							/>
						))}
					</div>
					<StepActions>
						<div className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(220px,auto)] sm:gap-4">
							<p aria-live="polite" className="text-sm">
								{answered.length
									? answered
											.map(
												({ symbol }) =>
													`${symbol} ${answers[symbol]?.rises ? "will rise" : "won’t rise"}`,
											)
											.join(", ")
									: "Tap an answer first."}
							</p>
							<Button
								disabled={!answered.length}
								onClick={() => setStep("price")}
							>
								Next: price
							</Button>
						</div>
					</StepActions>
				</>
			) : null}

			{step === "price" ? (
				<>
					{preview}
					<Card>
						<PriceSelector value={wholePrice} onChange={setPrice} />
						<div className="border-t border-line pt-4">
							<CopiesSelector value={copies} onChange={setCopies} />
						</div>
					</Card>
					<div className="grid gap-2">
						<KeyValueList items={outlook} />
						<p className="text-sm text-ink-soft">
							{whenSold} You put in 1.6 of the price for each copy. After the
							round it comes back, minus what you owe for mistakes.
						</p>
					</div>
					<StepActions>
						<DepositCard
							{...money}
							action="Next: check"
							onContinue={() => setStep("check")}
						/>
					</StepActions>
				</>
			) : null}

			{step === "check" ? (
				<>
					<section className="grid gap-3">
						<SectionHeader
							level={3}
							title="Your answer"
							action={
								<Button
									variant="link"
									className="min-h-8 text-sm"
									aria-label="Change your answer"
									onClick={() => setStep("answer")}
								>
									Change
								</Button>
							}
						/>
						{preview}
						{skipped.length ? (
							<p className="text-sm text-ink-soft">
								You skip {list(skipped.map(({ symbol }) => symbol))}. Buyers
								find that out when the forecast opens. You earn or lose about{" "}
								{share === 0.5 ? "half" : `${Math.round(share * 100)}%`} of what
								a full forecast does.
							</p>
						) : null}
					</section>
					<section className="grid gap-3">
						<SectionHeader
							level={3}
							title="Your price"
							action={
								<Button
									variant="link"
									className="min-h-8 text-sm"
									aria-label="Change your price"
									onClick={() => setStep("price")}
								>
									Change
								</Button>
							}
						/>
						<KeyValueList
							items={[
								{
									label: "You sell",
									value: `${copiesText(copies)}, ${formatExactUsdc(price)} USDC each`,
								},
								...outlook,
							]}
						/>
						<p className="text-sm text-ink-soft">
							{whenSold} A forecast that is never opened loses the whole deposit
							of every sold copy.
						</p>
					</section>
					<StepActions>
						<DepositCard
							{...money}
							action={`${balance === null ? "Log in, seal" : "Seal"} and put in ${formatExactUsdc(deposit)} USDC`}
							onChangeOffer={() => setStep("price")}
							onContinue={() =>
								onSeal({
									probabilities: given.map(probabilityOf),
									price,
									copies,
									deposit,
								})
							}
						>
							<p className="text-sm">
								If it is wrong, you lose up to {formatUsdc(ifWrong)} USDC.{" "}
								<strong>You can’t change or cancel it</strong> after this.
							</p>
						</DepositCard>
					</StepActions>
				</>
			) : null}
		</div>
	);
}
