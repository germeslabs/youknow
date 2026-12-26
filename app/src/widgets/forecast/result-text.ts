import {
	type BuyerEnding,
	countRight,
	formatExactUsdc,
	formatUsdc,
	isUnderCent,
	type ScoredCall,
	type SellerEnding,
} from "#/features/forecast";
import type { ResultBanner } from "#/widgets/banknotes";

export type ResultText = {
	status: Parameters<typeof ResultBanner>[0]["status"];
	/** The words of the badge: the colour is never the only sign. */
	label: string;
	title: string;
	description: string;
};

type Times = { revealDeadline: string; voidAfter: string };

function plural(count: number, one: string, many: string) {
	return `${count} ${count === 1 ? one : many}`;
}

/** The page of somebody who did not buy says the same about "each buyer". */
export function buyerText(
	ending: BuyerEnding,
	{
		price,
		back,
		calls,
		seller,
		isVisitor,
		revealDeadline,
		voidAfter,
		mostBack,
	}: Times & {
		price: bigint;
		back: bigint;
		/** What comes back if the forecast is never opened. */
		mostBack: bigint;
		calls: readonly ScoredCall[] | null;
		seller: string;
		isVisitor: boolean;
	},
): ResultText {
	const You = isVisitor ? "Each buyer" : "You";
	const paid = formatExactUsdc(price);
	const got = formatUsdc(back);
	const change = back - price;
	const result = isUnderCent(change)
		? `${You} lost nothing`
		: `${You} ${change > 0n ? "made" : "paid"} ${formatUsdc(change)} USDC`;
	const { right, total } = countRight(calls ?? []);
	switch (ending) {
		case "wrong":
			return {
				status: "win",
				label: `${seller} was wrong`,
				title: result,
				description: `Paid ${paid}, got ${got} back. The extra money came from the seller’s deposit.`,
			};
		case "mixed":
			return {
				status: "half",
				label: `${seller} got ${right} of ${total} right`,
				title: result,
				description: `Paid ${paid}, got ${got} back. Right and wrong calls partly cancel out.`,
			};
		case "right":
			return {
				status: "paid",
				label: `${seller} was right`,
				title: isUnderCent(change) ? result : `${result} for a good forecast`,
				description: `${total === 1 ? "The call" : "Every call"} came true, so the seller earned ${formatUsdc(change)}. The other ${got} came back.`,
			};
		case "noOpinion":
			return {
				status: "half",
				label: "The seller had no opinion",
				title: result,
				description: `A forecast of exactly 50% has no side and costs nothing. All ${got} came back.`,
			};
		case "neverOpened":
			return {
				status: "never",
				label: `${seller} never opened the forecast`,
				title: result,
				description: `A hidden forecast counts as the worst one. ${You} got everything back and the most a seller can pay.`,
			};
		case "cancelled":
			return {
				status: "cancelled",
				label: "This round was cancelled",
				title: `${You} got all ${paid} USDC back`,
				description:
					"There was no price for the end of the round, so nobody could be right or wrong. Nobody won and nobody lost.",
			};
		case "waitingForSeller":
			return {
				status: "waiting",
				label: "Waiting for the seller",
				title: isVisitor ? "Counting the result" : "Counting your result",
				description: `The forecast can be opened until ${revealDeadline}. If it stays hidden, ${isVisitor ? "each buyer gets" : "you get"} ${formatUsdc(mostBack)} USDC.`,
			};
		case "counting":
		case "noPrice":
			return waitingText(ending, voidAfter, {
				counting: isVisitor ? "Counting the result" : "Counting your result",
				safe: isVisitor
					? "The buyers’ money is safe"
					: `Your ${paid} USDC is safe`,
			});
	}
}

export function sellerText(
	ending: SellerEnding,
	{
		deposit,
		gain,
		sold,
		calls,
		revealDeadline,
		voidAfter,
	}: Times & {
		deposit: bigint;
		gain: bigint;
		sold: number;
		calls: readonly ScoredCall[] | null;
	},
): ResultText {
	const { right, total } = countRight(calls ?? []);
	const label = total
		? `${right} of ${total} right`
		: "Your forecast had no opinion";
	const buyers = plural(sold, "buyer", "buyers");
	switch (ending) {
		case "earned":
			return {
				status: "earn",
				label,
				title: `You earned ${formatUsdc(gain)} USDC`,
				description: `${buyers} paid for it, and the whole deposit came back.`,
			};
		case "lost":
			return {
				status: "lose",
				label,
				title: `You lost ${formatUsdc(gain)} USDC`,
				description: `${buyers} ${sold === 1 ? "was" : "were"} paid from the deposit. The rest of it came back.`,
			};
		case "even":
			return {
				status: "half",
				label,
				title: "You lost nothing and earned nothing",
				description: `${buyers} had it, and the whole deposit came back.`,
			};
		case "neverOpened":
			return {
				status: "never",
				label: "Your forecast was never opened",
				title: `You lost ${formatUsdc(gain)} USDC`,
				description: `A hidden forecast loses 1.6 of the price for each sold copy, and ${plural(sold, "copy was", "copies were")} sold.`,
			};
		case "nobodyBought":
			return {
				status: "cancelled",
				label: "Nobody bought it",
				title: "You got the deposit back",
				description:
					"No copies were sold, so there was nothing to win or lose.",
			};
		case "cancelled":
			return {
				status: "cancelled",
				label: "This round was cancelled",
				title: "You got the deposit back",
				description:
					"There was no price for the end of the round, so nobody won and nobody lost.",
			};
		case "waitingForSeller":
			return {
				status: "waiting",
				label: "Your forecast is not opened yet",
				title: "Counting your result",
				description: `It has to be opened by ${revealDeadline}. After that you lose 1.6 of the price for each sold copy.`,
			};
		case "counting":
		case "noPrice":
			return waitingText(ending, voidAfter, {
				counting: "Counting your result",
				safe: `Your ${formatExactUsdc(deposit)} USDC is safe`,
			});
	}
}

function waitingText(
	ending: "counting" | "noPrice",
	voidAfter: string,
	titles: { counting: string; safe: string },
): ResultText {
	if (ending === "counting")
		return {
			status: "waiting",
			label: "The round is over",
			title: titles.counting,
			description:
				"It takes about two minutes. You can close this page: the money comes by itself.",
		};
	return {
		status: "waiting",
		label: "No end price yet",
		title: titles.safe,
		description: `We wait for the price until ${voidAfter}. If there is none, the round is cancelled and everyone gets their own money back.`,
	};
}
