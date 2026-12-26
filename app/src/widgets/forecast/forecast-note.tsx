import { answerOf, isRight } from "#/features/forecast";
import { type Asset, PriceChange } from "#/features/product-display";
import { ConfidenceNote, type NoteFace } from "#/widgets/banknotes";
import { SectionHeader } from "@/components/ui/section-header";

/** One opened call. Never build it from a sealed forecast. */
export type OpenedCall = {
	asset: Asset;
	/** Basis points for "ends higher". */
	probability: number;
	/** Null until the round has a result. */
	endedHigher: boolean | null;
	/** The change of the price in percent, now or at the end. */
	change?: string;
};

export function noteFace({
	asset,
	probability,
	endedHigher,
	change,
}: OpenedCall): NoteFace {
	const answer = answerOf(probability);
	const percent =
		change === undefined
			? undefined
			: `${(Number(change) > 0 && !change.startsWith("+") ? "+" : "") + change.replace("-", "−")}%`;
	return {
		asset,
		answer,
		outcome:
			!answer || endedHigher === null
				? undefined
				: isRight({ probability, endedHigher })
					? "Right"
					: "Wrong",
		detail: percent && endedHigher === null ? `Now ${percent}` : percent,
	};
}

export function ForecastNote({
	address,
	asset,
	probability,
	endedHigher,
	change,
}: OpenedCall & { address: string }) {
	const answer = answerOf(probability);
	const isFinal = endedHigher !== null;
	return (
		<div className="grid min-w-0 gap-1.5">
			<ConfidenceNote
				address={address}
				confidence={answer?.sure ?? 50}
				call={
					answer
						? `${asset.symbol} ${answer.rises ? "will rise" : "won’t rise"}`
						: `No opinion about ${asset.symbol}`
				}
				result={
					answer && isFinal
						? isRight({ probability, endedHigher })
							? "Right"
							: "Wrong"
						: undefined
				}
			/>
			{change === undefined ? null : (
				<p className="text-sm text-ink-soft">
					{asset.symbol} {isFinal ? "at the end" : "now"}{" "}
					<PriceChange percent={change} />
				</p>
			)}
		</div>
	);
}

/** All calls of one opened forecast, one note for each coin of the round. */
export function ForecastNotes({
	title,
	address,
	calls,
	hint,
}: {
	title: string;
	address: string;
	/** Null when this browser does not have the answers of its own seller. */
	calls: readonly OpenedCall[] | null;
	hint?: string;
}) {
	return (
		<section className="grid min-w-0 gap-3">
			<SectionHeader level={3} title={title} description={hint} />
			{calls ? (
				calls.map((call) => (
					<ForecastNote key={call.asset.symbol} address={address} {...call} />
				))
			) : (
				<p>
					Your answers are in the file you saved. They appear here once the
					forecast is opened for everybody.
				</p>
			)}
		</section>
	);
}
