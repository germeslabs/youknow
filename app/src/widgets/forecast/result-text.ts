import {
	type BuyerEnding,
	countRight,
	formatExactUsdc,
	formatUsdc,
	isUnderCent,
	type ScoredCall,
	type SellerEnding,
} from "#/features/forecast";

export const pillStyles = {
	win: "bg-good text-white",
	earn: "bg-good text-white",
	half: "bg-[#9cd9c3]",
	paid: "bg-[#d5cbf5]",
	lose: "bg-[#d5cbf5]",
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

type TextInput = {
	side: "buyer" | "visitor" | "seller";
	seller: string;
	round?: number;
	paid: bigint;
	change: bigint;
	calls: readonly ScoredCall[] | null;
	question: string;
	revealDeadline: string;
	voidAfter: string;
	mostBack: bigint;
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

export function resultText(
	ending: BuyerEnding | SellerEnding,
	input: TextInput,
): ResultText {
	const {
		side,
		round,
		seller,
		change,
		question,
		calls,
		revealDeadline,
		voidAfter,
		mostBack,
	} = input;
	const visitor = side === "visitor",
		own = side === "seller";
	const paid = formatExactUsdc(input.paid);
	const amount = formatUsdc(change);
	const counting = visitor ? "Counting the result" : "Counting your result";
	switch (ending) {
		case "counting":
			return {
				status: "waiting",
				label: "The round is over",
				title: counting,
				description:
					"It takes about two minutes. You can close this page. The money comes by itself.",
			};
		case "noPrice":
			return {
				status: "waiting",
				label: "No end price yet",
				title: visitor ? "Waiting for the price" : `Your ${paid} USDC is safe`,
				description: `We wait for the price until ${voidAfter}. If there is none, the round is cancelled and everyone gets their money back.`,
			};
		case "waitingForSeller":
			return {
				status: "waiting",
				label: own ? "Your forecast is still sealed" : "Waiting for the seller",
				title: counting,
				description: own
					? `Open the forecast by ${revealDeadline} or lose the deposit for every sold copy.`
					: `The forecast can be opened until ${revealDeadline}. If it stays hidden, ${visitor ? "each buyer gets" : "you get"} ${formatUsdc(mostBack)} USDC.`,
			};
	}
	const statuses = {
		wrong: "win",
		right: "paid",
		mixed: "half",
		noOpinion: "half",
		neverOpened: "never",
		cancelled: "cancelled",
		earned: "earn",
		lost: "lose",
		even: "half",
		nobodyBought: "cancelled",
	} as const;
	const status = statuses[ending];
	const label =
		ending === "cancelled"
			? "Round cancelled"
			: ending === "nobodyBought"
				? "Nobody bought it"
				: ending === "neverOpened"
					? own
						? "Your forecast was never opened"
						: `${seller} never opened the forecast`
					: verdict(own ? "Your forecast" : seller, calls ?? []);
	const description = `The question for this round was “${question}”`;
	if (visitor)
		return {
			status,
			label: round === undefined ? "Finished" : `Finished, round ${round}`,
			title:
				ending === "cancelled"
					? `${round === undefined ? "The round" : `Round ${round}`} was cancelled`
					: label,
			description,
		};
	const title = own
		? status === "cancelled"
			? "You got the deposit back"
			: isUnderCent(change)
				? "You lost nothing and earned nothing"
				: `You ${change > 0n ? "earned" : "lost"} ${amount} USDC`
		: ending === "cancelled"
			? `You got all ${paid} USDC back`
			: isUnderCent(change)
				? "You lost nothing"
				: `You ${change > 0n ? "made" : "paid"} ${amount} USDC${ending === "right" ? " for a good forecast" : ""}`;
	return { status, label, title, description };
}
