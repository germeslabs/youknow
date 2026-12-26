import { type CallCount, shareText } from "../domain/calls";
import { RecordChart } from "./record-chart";

/** A finished round in which the seller took a side. The times are texts. */
export type SellerRound = CallCount & { start: string; end: string };

export type SellerRecord = CallCount & {
	name: string;
	/** Oldest first. Together they have all the calls. */
	rounds: readonly SellerRound[];
};

/** Every right call lifts the line by one and every wrong one lowers it, so the dotted line is a coin flip. */
export function SellerPerformanceChart({
	name,
	calls,
	rightCalls,
	rounds,
}: SellerRecord) {
	const [first, last] = [rounds[0], rounds.at(-1)];
	if (!first || !last)
		return (
			<p>
				<b className="font-semibold">{name} has no finished calls yet</b>
			</p>
		);
	let value = 0;
	const steps = rounds.map((round) => {
		value += 2 * round.rightCalls - round.calls;
		return {
			value,
			when: round.end,
			text: `${round.rightCalls} of ${round.calls} right`,
		};
	});
	const wrong = calls - rightCalls;
	return (
		<RecordChart
			value={shareText({ calls, rightCalls })}
			title="of calls were right"
			text={`${rightCalls} right, ${wrong} wrong`}
			steps={[{ value: 0, when: first.start, text: "Start" }, ...steps]}
			label={`${rightCalls} right calls and ${wrong} wrong calls`}
			from={first.start}
			to={last.end}
			hint="Above the dotted line: better than a coin flip."
		/>
	);
}
