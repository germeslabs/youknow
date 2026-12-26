import { cn } from "@/lib/utils";
import btc from "./marks/btc.svg";
import eth from "./marks/eth.svg";
import sol from "./marks/sol.svg";

/** The marks are the ones of docs/design/prototype.html and belong to their owners. */
const marks: Record<string, string> = {
	BTC: btc.src,
	ETH: eth.src,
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
