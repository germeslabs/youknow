"use client";

import { type ReactNode, useEffect, useState } from "react";
import { ForecastStatus, type ForecastStatusName } from "#/features/forecast";
import { AskAgent } from "#/widgets/ai-agents/connect-agent";
import { AppNavigation } from "#/widgets/application-shell";
import {
	ForecastColumns,
	ForecastResult,
	type ForecastResultProps,
	forecastQuestion,
	OfferCard,
	type OfferCardProps,
	RunningCard,
	SealedForecast,
} from "#/widgets/forecast";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Heading } from "@/components/ui/heading";
import { NativeSelect } from "@/components/ui/native-select";
import { Toast } from "@/components/ui/toast";
import { connection } from "./agent-example";
import { Example } from "./example";
import { ForecastDetails, type PastRound } from "./forecast-details";
import {
	type EndingName,
	endings,
	forecastForAgent,
	sealedForecast,
	seller,
	times,
} from "./forecast-example-data";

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
		<FormField label={label} className="min-w-0 max-w-sm flex-1 basis-48">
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

const offers = {
	"On sale": { status: "onSale" },
	"Sold out": { status: "soldOut", copiesLeft: 0 },
	"Sales closed": { status: "salesClosed", salesCloseIn: 0 },
	"Old data": { status: "onSale", isOld: true },
	"The hour is running": { status: "salesClosed" },
} satisfies Record<
	string,
	Partial<OfferCardProps> & { status: ForecastStatusName }
>;
type OfferName = keyof typeof offers;

export function ForecastExample({
	onNotice,
}: {
	onNotice: (text: string) => void;
}) {
	const elapsed = useElapsed();
	const [offerName, setOffer] = useState<OfferName>("On sale");
	const [past, setPast] = useState<PastRound | null>(null);
	const { address, assets, price } = sealedForecast;
	const {
		status,
		...offer
	}: Partial<OfferCardProps> & {
		status: ForecastStatusName;
	} = offers[offerName];
	const running = offerName === "The hour is running";
	return (
		<Example
			number="01"
			title="A sealed forecast"
			controls={<ForecastStatus status={past ? "finished" : status} />}
		>
			<DemoControls>
				{past ? (
					<Button size="sm" onClick={() => setPast(null)}>
						Back to the forecast
					</Button>
				) : (
					<Choice
						label="Try a situation"
						options={keys(offers)}
						value={offerName}
						onChange={setOffer}
					/>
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
					facts={past.facts}
					assets={assets}
					seller={seller}
					sold={3}
				/>
			) : (
				<>
					<header className="grid justify-items-start gap-2">
						<Button
							variant="link"
							size="sm"
							className="px-0"
							onClick={() => onNotice("This link leads to the market.")}
						>
							← Market
						</Button>
						<Heading level={3} size="lg">
							{forecastQuestion(assets, times.starts, times.ends)}
						</Heading>
						<p className="text-ink-soft">
							{running
								? `The hour is running. ${seller.name}’s answers become public at ${times.ends}, until then only buyers see them.`
								: `${seller.name} has sealed an answer for each coin. A buyer reads it at ${times.starts}.`}
						</p>
					</header>
					<ForecastColumns
						main={
							<SealedForecast
								address={address}
								assets={assets}
								coupon={
									running
										? {
												label: "Public at",
												value: times.ends,
												unit: "for everybody",
											}
										: {
												label: "Opens at",
												value: times.starts,
												unit: "for buyers",
											}
								}
							/>
						}
						more={
							<ForecastDetails
								stage={running ? "running" : "sale"}
								onOpen={setPast}
							/>
						}
						side={
							running ? (
								<RunningCard
									publicIn={END_IN - elapsed}
									starts={times.starts}
									seller={seller.name}
									onNext={() =>
										onNotice("This link leads to the next forecast.")
									}
								/>
							) : (
								<OfferCard
									price={price}
									copiesLeft={7}
									salesCloseIn={START_IN - 30 - elapsed}
									nextSale={times.starts}
									alternative={{
										seller: "Slowhand",
										onOpen: () => onNotice("This link leads to Slowhand."),
									}}
									ask={
										<AskAgent
											connection={connection}
											forecast={forecastForAgent}
										/>
									}
									{...offer}
								/>
							)
						}
					/>
				</>
			)}
		</Example>
	);
}

function resultActions(onNotice: (text: string) => void) {
	return {
		onOtherSellers: () => onNotice("This link leads to the market."),
		onFinishedRounds: () => onNotice("This link leads to finished rounds."),
		onSameSeller: () => onNotice("This link leads to the same seller."),
	};
}

export function EndingsExample({
	onNotice,
}: {
	onNotice: (text: string) => void;
}) {
	const [name, setName] = useState<EndingName>("Both wrong");
	const ending: { facts: ForecastResultProps["facts"]; sold?: number } =
		endings[name];
	return (
		<Example number="02" title="How a round ends">
			<DemoControls>
				<Choice
					label="Ending"
					options={keys(endings)}
					value={name}
					onChange={setName}
				/>
			</DemoControls>
			<ForecastResult
				{...resultActions(onNotice)}
				{...times}
				assets={sealedForecast.assets}
				round={14}
				facts={ending.facts}
				seller={seller}
				price={sealedForecast.price}
				sold={ending.sold ?? 3}
			/>
		</Example>
	);
}

const statusNames: readonly ForecastStatusName[] = [
	"onSale",
	"soldOut",
	"salesClosed",
	"counting",
	"noPrice",
	"finished",
	"neverOpened",
	"cancelled",
];

export function StatusExample() {
	return (
		<Example number="03" title="States of a forecast">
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

export function ForecastExamples() {
	const [note, setNote] = useState({ id: 0, text: "" });
	const setNotice = (text: string) =>
		setNote(({ id }) => ({ id: id + 1, text }));
	return (
		<>
			<ForecastExample onNotice={setNotice} />
			<EndingsExample onNotice={setNotice} />
			<StatusExample />
			<Toast noteId={note.id} onDismiss={() => setNotice("")}>
				{note.text}
			</Toast>
			<AppNavigation
				mobile
				current="market"
				hrefs={{ market: "#market", sellers: "#sellers" }}
				onNavigate={() => setNotice("The menu does nothing in this demo.")}
			/>
		</>
	);
}
