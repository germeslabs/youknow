import { Countdown } from "@/components/ui/countdown";
import { DisplayText } from "@/components/ui/display-text";

export type RoundPhase = "waiting" | "running" | "counting" | "done";

const texts: Record<RoundPhase, string> = {
	waiting: "until the round starts",
	running: "left in this round",
	counting: "Counting the result",
	done: "USDC extra for the buyers",
};

/** The time a round has left, and then what its buyers got. It has no clock: the caller passes the seconds. */
export function RoundCountdown({
	phase,
	seconds,
	extra,
}: {
	phase: RoundPhase;
	/** Until the start, then until the end. */
	seconds: number;
	/** The extra for the buyers as text. It is shown when the round is done. */
	extra: string;
}) {
	return (
		<div className="min-w-0">
			<DisplayText size="summary" className="block" role="timer">
				{phase === "done" ? (
					extra
				) : (
					<Countdown format="compact" seconds={seconds} />
				)}
			</DisplayText>
			<p className="mt-1">{texts[phase]}</p>
		</div>
	);
}
