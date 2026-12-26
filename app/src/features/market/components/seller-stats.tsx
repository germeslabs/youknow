import { Stat, StatGroup } from "@/components/ui/stat";
import { Text } from "@/components/ui/text";
import {
	countRounds,
	ENOUGH_ROUNDS,
	type SellerRecord,
} from "../domain/records";

/** The same words wherever the number stands. */
export const AVERAGE_SCORE_NOTE =
	"Average score: what one forecast brought the seller on average, in percent of its price. All forecasts count the same, so it does not say who made money in total.";

export function signedPercent(value: number): string {
	const rounded = Math.round(value);
	const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
	return `${sign}${Math.abs(rounded)}%`;
}

/** The figures of one seller. Do not render it when nobody counts them. */
export function SellerStats({ record }: { record: SellerRecord }) {
	const { rounds, calls, right, neverOpened, averageScore } = record;
	if (rounds === 0)
		return (
			<Text tone="muted">
				No finished forecasts yet. The first results appear here after the
				round.
			</Text>
		);
	return (
		<div className="grid min-w-0 gap-2">
			<StatGroup>
				<Stat
					label="Calls right"
					value={calls > 0 ? `${right} of ${calls}` : "None"}
				/>
				<Stat label="Rounds" value={rounds} />
				<Stat label="Never opened" value={neverOpened} />
				<Stat label="Average score" value={signedPercent(averageScore)} />
			</StatGroup>
			<Text size="sm" tone="muted">
				{AVERAGE_SCORE_NOTE}
				{rounds < ENOUGH_ROUNDS
					? ` Only ${countRounds(rounds)} so far, too few to judge.`
					: ""}
			</Text>
		</div>
	);
}
