import type { ComponentProps } from "react";
import { type ChartColumn, ColumnChart } from "@/components/ui/column-chart";
import { ForecastHighlight } from "./forecast-highlight";

/** What the buyers of finished rounds got on top, and the details of the chosen round. */
export function RoundPayoutHistory({
	columns,
	value,
	onValueChange,
	endTime,
	paidExtra,
	bought,
	highlights,
}: {
	/** One for each round, from the oldest to the newest. */
	columns: readonly ChartColumn[];
	/** The id of the chosen round. The rest is about this round. */
	value: string;
	onValueChange: (id: string) => void;
	endTime: string;
	/** So many purchases brought back more than they cost. */
	paidExtra: number;
	/** All purchases, as text: "3 forecasts". */
	bought: string;
	highlights: readonly ({ id: string } & ComponentProps<
		typeof ForecastHighlight
	>)[];
}) {
	return (
		<>
			<ColumnChart
				label="Extra paid to buyers, by round"
				items={columns}
				value={value}
				onValueChange={onValueChange}
			/>
			<p>
				<b className="font-semibold">Round that ended at {endTime}.</b>{" "}
				{paidExtra} of {bought} paid extra.
				{highlights.length ? " These paid the most:" : ""}
			</p>
			{highlights.length ? (
				<div className="grid gap-2 md:grid-cols-3 md:gap-3">
					{highlights.map(({ id, ...highlight }) => (
						<ForecastHighlight key={id} {...highlight} />
					))}
				</div>
			) : null}
		</>
	);
}
