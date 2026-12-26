import type { ReactNode } from "react";
import { Stat, StatGroup } from "@/components/ui/stat";

export type MarketFact = readonly [
	name: string,
	value: ReactNode,
	isGood?: boolean,
];

/** Numbers with their names: under the main number of a page, or between two lines in a card. */
export function MarketFacts({
	items,
	variant = "page",
}: {
	items: readonly MarketFact[];
	variant?: "page" | "card";
}) {
	const isCard = variant === "card";
	return (
		<StatGroup
			// On a phone four numbers of a page make two rows.
			layout={isCard ? "default" : items.length > 3 ? "pairs" : "row"}
			className={
				isCard
					? "grid grid-cols-3 gap-3.5 border-y border-line py-3.5 md:gap-3.5"
					: "mt-[18px] md:mt-6"
			}
		>
			{items.map(([name, value, isGood]) => (
				<Stat
					key={name}
					label={name}
					value={value}
					size={isCard ? "default" : "compact"}
					tone={isGood ? "good" : "default"}
				/>
			))}
		</StatGroup>
	);
}
