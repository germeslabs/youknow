import type { ReactNode, Ref } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Countdown } from "@/components/ui/countdown";
import { displayTextVariants } from "@/components/ui/display-text";
import { KeyValueList } from "@/components/ui/key-value-list";
import { SectionHeader } from "@/components/ui/section-header";
import {
	buyerReturn,
	depositFor,
	formatExactUsdc,
	formatSignedUsdc,
	formatUsdc,
	type ScoredCall,
	scoreOf,
	sellerShare,
} from "../domain/money";

/** Why the server did not open a bought forecast: docs/specs/site.md, section 3. */
const refusals = {
	signature: [
		"Sign once more",
		"The signature is too old or from another wallet.",
	],
	notBuyer: [
		"This wallet did not buy the forecast",
		"Change to the wallet that paid for it.",
	],
	tooEarly: [
		"The round has not started yet",
		"You can open the forecast as soon as it starts.",
	],
	undelivered: [
		"We could not deliver the forecast",
		"This is our fault. The result of the round still counts.",
	],
	unavailable: ["We can’t check it now", "Try again in a minute."],
} as const;

export type OpenRefusal = keyof typeof refusals;

export type DealSummaryProps = {
	price: bigint;
	/** Times as the page shows them, such as "14:00". */
	starts: string;
	ends: string;
	/** Seconds until the start, or until the end once the round runs. */
	secondsLeft: number;
} & (
	| { stage: "bought"; onRemind: () => void; onMarket: () => void }
	| {
			stage: "ready";
			openButtonRef?: Ref<HTMLButtonElement>;
			/** True while the wallet or the server answers. */
			isOpening?: boolean;
			refusal?: OpenRefusal;
			onOpen: () => void;
	  }
	/** `calls` as if the round ended now. Null while the prices are unknown. */
	| { stage: "open"; calls: readonly ScoredCall[] | null }
	| { stage: "selling"; sold: number; copies: number }
	| {
			stage: "sold";
			sold: number;
			copies: number;
			/** Null when this browser does not have the answers, or without prices. */
			calls: readonly ScoredCall[] | null;
	  }
);

function TimeLeft({ label, seconds }: { label: string; seconds: number }) {
	return (
		<div>
			<p className="text-ink-soft">{label}</p>
			<Countdown
				seconds={seconds}
				className={displayTextVariants({ size: "lg" })}
			/>
		</div>
	);
}

function Note({ children }: { children: ReactNode }) {
	return <p className="text-sm text-ink-soft">{children}</p>;
}

/** The facts of a running deal, for its buyer or its seller. The finished one is `ForecastResult`. */
export function DealSummary(props: DealSummaryProps) {
	const { price, starts, ends, secondsLeft } = props;
	const paid = { label: "You paid", value: `${formatExactUsdc(price)} USDC` };
	switch (props.stage) {
		case "bought":
			return (
				<Card>
					<SectionHeader
						level={3}
						title={`Nothing to do until ${starts}`}
						description={`Then you open it with a free signature. After ${ends} the money comes by itself.`}
					/>
					<KeyValueList
						items={[
							paid,
							{ label: "Opens in", value: <Countdown seconds={secondsLeft} /> },
						]}
					/>
					<Button onClick={props.onRemind}>Remind me at {starts}</Button>
					<Button variant="secondary" onClick={props.onMarket}>
						Buy another one
					</Button>
				</Card>
			);
		case "ready": {
			const refusal = props.refusal && refusals[props.refusal];
			// Another try cannot help here.
			const isFinal = props.refusal === "undelivered";
			return (
				<Card>
					<SectionHeader
						level={3}
						title="Open it with your wallet"
						description="A free signature shows that this copy is yours. No money moves."
					/>
					{refusal ? (
						<Alert tone="warning" live title={refusal[0]}>
							{refusal[1]}
						</Alert>
					) : null}
					{isFinal ? null : (
						<Button
							ref={props.openButtonRef}
							disabled={props.isOpening}
							onClick={props.onOpen}
						>
							{props.isOpening
								? "Waiting for your wallet"
								: "Open the forecast"}
						</Button>
					)}
					<Note>
						Round ends in <Countdown seconds={secondsLeft} />. After a reload
						you sign again.
					</Note>
				</Card>
			);
		}
		case "open":
			return (
				<Card>
					<TimeLeft label="Round ends in" seconds={secondsLeft} />
					<KeyValueList
						items={[
							{
								label: "If it ended now",
								value: props.calls
									? `${formatUsdc(buyerReturn(price, scoreOf(props.calls)))} back`
									: "No price yet",
							},
							paid,
						]}
					/>
					<Note>After {ends} the money comes by itself.</Note>
				</Card>
			);
		case "selling":
		case "sold": {
			const { sold, copies } = props;
			const facts = [
				{ label: "Copies sold", value: `${sold} of ${copies}` },
				{ label: "Price of a copy", value: `${formatExactUsdc(price)} USDC` },
				{
					label: "Deposit",
					value: `${formatExactUsdc(depositFor(price, copies))} USDC`,
				},
			];
			if (props.stage === "selling")
				return (
					<Card>
						<SectionHeader
							level={3}
							title={`Nothing to do until ${starts}`}
							description={`Nobody sees the answers before ${starts}, not even buyers.`}
						/>
						<KeyValueList
							items={[
								{
									label: "Opens in",
									value: <Countdown seconds={secondsLeft} />,
								},
								...facts,
							]}
						/>
					</Card>
				);
			return (
				<Card>
					<TimeLeft label="Round ends in" seconds={secondsLeft} />
					<KeyValueList
						items={[
							...(props.calls
								? [
										{
											label: "If it ended now",
											value: `${formatSignedUsdc(
												sellerShare(price, scoreOf(props.calls)) * BigInt(sold),
											)} USDC`,
										},
									]
								: []),
							...facts,
						]}
					/>
					<Note>After {ends} the money comes by itself.</Note>
				</Card>
			);
		}
	}
}
