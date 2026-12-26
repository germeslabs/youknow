import {
	countRight,
	type Ending,
	formatUsdc,
	type ScoredCall,
} from "#/features/forecast";

export const pillStyles = {
	win: "bg-good text-white",
	half: "bg-[#9cd9c3]",
	paid: "bg-[#d5cbf5]",
	never: "bg-[#f2ae96]",
	cancelled: "bg-line",
	waiting: "bg-[#f8d9ae]",
};
export type ResultText = {
	status: keyof typeof pillStyles;
	label: string;
	title: string;
	description: string;
};

function verdict(who: string, calls: readonly ScoredCall[]) {
	const { right, total } = countRight(calls);
	if (!total) return `${who} had no opinion`;
	if (right !== 0 && right !== total)
		return total === 2
			? `${who} was right about one of two`
			: `${who} got ${right} of ${total} right`;
	const scope =
		total === 2 ? " about both" : total > 2 ? ` about all ${total}` : "";
	return `${who} was ${right ? "right" : "wrong"}${scope}`;
}

/** The site tells everybody the same: what the seller said and what became of one copy. */
export function resultText(
	ending: Ending,
	{
		seller,
		round,
		calls,
		question,
		revealDeadline,
		voidAfter,
		mostBack,
	}: {
		seller: string;
		round?: number;
		calls: readonly ScoredCall[] | null;
		question: string;
		revealDeadline: string;
		voidAfter: string;
		mostBack: bigint;
	},
): ResultText {
	const finished = {
		label: round === undefined ? "Finished" : `Finished, round ${round}`,
		description: `This round is over. The question was: ${question}`,
	};
	switch (ending) {
		case "counting":
			return {
				status: "waiting",
				label: "The round is over",
				title: "Counting the result",
				description:
					"It takes about two minutes. Then the money goes out by itself.",
			};
		case "noPrice":
			return {
				status: "waiting",
				label: "No end price yet",
				title: "Waiting for the price",
				description: `Pyth has not published the end price. If there is none by ${voidAfter}, the round is cancelled and everyone gets their own money back.`,
			};
		case "waitingForSeller":
			return {
				status: "waiting",
				label: "Waiting for the seller",
				title: "Counting the result",
				description: `The forecast can be opened until ${revealDeadline}. If it stays hidden, each buyer gets ${formatUsdc(mostBack)} USDC.`,
			};
		case "cancelled":
			return {
				...finished,
				status: "cancelled",
				label: "Round cancelled",
				title: `${round === undefined ? "The round" : `Round ${round}`} was cancelled`,
			};
		case "neverOpened":
			return {
				...finished,
				status: "never",
				title: `${seller} never opened the forecast`,
			};
		default:
			return {
				...finished,
				status: (
					{
						wrong: "win",
						right: "paid",
						mixed: "half",
						noOpinion: "half",
					} as const
				)[ending],
				title: verdict(seller, calls ?? []),
			};
	}
}
