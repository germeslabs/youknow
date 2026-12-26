import { Stat, StatGroup } from "@/components/ui/stat";
import { Text } from "@/components/ui/text";
import { ENOUGH_ROUNDS, type SellerRecord } from "../domain/records";

export function signedPercent(value: number): string {
	const rounded = Math.round(value);
	const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
	return `${sign}${Math.abs(rounded)}%`;
}

/** The figures of one seller. Do not render it when nobody counts them. */
export function SellerStats({ record }: { record: SellerRecord }) {
	if (record.rounds === 0)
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
					value={
						record.calls > 0 ? `${record.right} of ${record.calls}` : "None"
					}
				/>
				<Stat
					label="Average score"
					value={signedPercent(record.averageScore)}
				/>
				<Stat label="Never opened" value={record.neverOpened} />
			</StatGroup>
			<Text size="sm" tone="muted">
				Score above zero: the seller earned money. Below zero: buyers did.
				{record.rounds < ENOUGH_ROUNDS
					? ` Only ${record.rounds} finished ${record.rounds === 1 ? "round" : "rounds"}, too few to judge.`
					: ""}
			</Text>
		</div>
	);
}
