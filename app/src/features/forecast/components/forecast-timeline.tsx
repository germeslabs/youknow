import type { EntryState, RoundPhase } from "@youknow/shared";
import { Timeline, TimelineItem } from "@/components/ui/timeline";

type Step = [title: string, state: "completed" | "current" | "upcoming"];

export type TimelineProps = {
	phase: RoundPhase;
	entry: EntryState;
	/** Times as the page shows them, such as "14:00". */
	starts: string;
	ends: string;
	side: "buyer" | "visitor" | "seller";
};

function stepsOf({ phase, entry, starts, ends, side }: TimelineProps): Step[] {
	const yours =
		side === "visitor" ? "The money is sent" : "Money is in your wallet";
	const ended: Step = [`The round ended at ${ends}`, "completed"];
	if (phase === "voided")
		return [
			["The forecast was sealed", "completed"],
			ended,
			["No price was published in time", "completed"],
			["Everyone gets their own money back", "completed"],
		];
	if (phase === "awaiting")
		return [
			ended,
			["The price at the end", "current"],
			["The forecast is opened and scored", "upcoming"],
			[yours, "upcoming"],
		];
	if (entry === "unrevealed" || (phase === "closed" && entry === "sealed"))
		return [
			["The forecast was sealed with a deposit", "completed"],
			ended,
			["Nobody opened the forecast in time", "completed"],
			["The deposit of the sold copies goes to the buyers", "completed"],
		];
	if (phase === "reveal" && entry === "sealed")
		return [
			ended,
			["The price at the end", "completed"],
			["The forecast is opened and scored", "current"],
			[yours, "upcoming"],
		];
	const isSale = phase === "open";
	const isLive = phase === "live";
	return [
		["The forecast is sealed with a deposit", "completed"],
		[`On sale until ${starts}`, isSale ? "current" : "completed"],
		[
			`Buyers read it, the round runs until ${ends}`,
			isSale ? "upcoming" : isLive ? "current" : "completed",
		],
		[
			"The forecast is scored and the money is sent",
			isSale || isLive ? "upcoming" : "completed",
		],
	];
}

/** What has happened, what happens now and what comes next. */
export function ForecastTimeline(props: TimelineProps) {
	return (
		<Timeline>
			{stepsOf(props).map(([title, state]) => (
				<TimelineItem key={title} title={title} state={state} />
			))}
		</Timeline>
	);
}
