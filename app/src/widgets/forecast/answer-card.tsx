import { useRef } from "react";
import {
	type Answer,
	ConfidenceSlider,
	DirectionSelector,
	saleLimits,
} from "#/features/forecast";
import { type Asset, AssetIcon } from "#/features/product-display";
import { paperFor } from "#/widgets/banknotes";
import { Button } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { cn } from "@/lib/utils";

/** The papers of the opened notes. */
const papers = {
	60: "border-transparent bg-[#fbe7cb]",
	70: "border-transparent bg-[#e8e2fa]",
	80: "border-transparent bg-[#ddf3ea]",
};

/** The question about one coin. After an answer it takes the colour of the note that buyers will open. */
export function AnswerCard({
	asset,
	answer,
	onChange,
}: {
	asset: Asset;
	answer: Answer | null;
	onChange: (answer: Answer | null) => void;
}) {
	const card = useRef<HTMLElement>(null);
	// Skipping keeps the level, so a second thought does not start from the beginning.
	const lastSure = useRef<number>(saleLimits.sure.start);
	const coin = asset.symbol;
	return (
		<section
			ref={card}
			aria-label={coin}
			tabIndex={-1}
			className={cn(
				"grid min-w-0 content-start gap-3 rounded-xl border-[1.5px] px-4 py-4 outline-none transition-colors motion-reduce:transition-none sm:p-[18px]",
				answer ? papers[paperFor(answer.sure)] : "border-line bg-white",
			)}
		>
			<div className="flex min-h-8 items-center justify-between gap-4">
				<Heading level={3} className="flex items-center gap-2 text-[26px]">
					<AssetIcon asset={asset} decorative />
					{coin}
				</Heading>
				{answer ? (
					<Button
						variant="link"
						className="min-h-8 text-sm"
						onClick={() => {
							lastSure.current = answer.sure;
							onChange(null);
							// The button is gone after this, and the focus with it.
							card.current?.focus();
						}}
					>
						Skip {coin}
					</Button>
				) : (
					<span className="text-sm text-ink-soft">Tap your answer</span>
				)}
			</div>
			<DirectionSelector
				coin={coin}
				rises={answer?.rises ?? null}
				onChange={(rises) =>
					onChange({ rises, sure: answer?.sure ?? lastSure.current })
				}
			/>
			{answer ? (
				<ConfidenceSlider
					coin={coin}
					value={answer.sure}
					onChange={(sure) => onChange({ ...answer, sure })}
				/>
			) : null}
		</section>
	);
}
