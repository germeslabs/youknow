import { cn } from "@/lib/utils";
import bnb from "./marks/bnb.svg";
import btc from "./marks/btc.svg";
import eth from "./marks/eth.svg";
import hype from "./marks/hype.svg";
import sol from "./marks/sol.svg";

/**
 * The marks belong to their owners. BTC, ETH and SOL are the ones of docs/design/prototype.html, HYPE is from
 * Hyperliquid and BNB from the cryptocurrency-icons set.
 */
const marks: Record<string, string> = {
	BNB: bnb.src,
	BTC: btc.src,
	ETH: eth.src,
	HYPE: hype.src,
	SOL: sol.src,
};

/** A small picture before the name of a coin. A coin that we have no picture for has only its name. */
export function CoinMark({
	symbol,
	className,
}: {
	symbol: string;
	className?: string;
}) {
	const mark = marks[symbol];
	if (!mark) return null;
	return (
		// biome-ignore lint/performance/noImgElement: a small SVG of our own needs no optimizer.
		<img
			src={mark}
			alt=""
			width={18}
			height={18}
			className={cn("size-[18px] shrink-0", className)}
		/>
	);
}
