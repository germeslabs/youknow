import { cn } from "@/lib/utils";
import type { CallCount } from "../domain/calls";

/** So many rounds show how a seller does lately. */
export const LAST_ROUNDS = 10;

/** How a round went. The three colours differ in lightness, so they also work without the colour. */
export const roundResults = [
	{ name: "all right", legend: "All coins right", look: "border-brand-blue" },
	{ name: "partly right", legend: "Some right", look: "border-partly" },
	{ name: "all wrong", legend: "All wrong", look: "border-brand-red" },
] as const;

/** How the last rounds with a call went, as one line in three parts that nobody has to count. */
export function LastRounds({
	rounds,
	className,
}: {
	/** Oldest first, each with at least one call. */
	rounds: readonly CallCount[];
	className?: string;
}) {
	const last = rounds.slice(-LAST_ROUNDS);
	const right = last.filter((round) => round.rightCalls === round.calls).length;
	const wrong = last.filter((round) => round.rightCalls === 0).length;
	const counts = [right, last.length - right - wrong, wrong];
	const parts = roundResults.map((result, i) => ({
		...result,
		count: counts[i] ?? 0,
	}));
	return (
		<span
			role="img"
			aria-label={`Last ${last.length} ${last.length === 1 ? "round" : "rounds"}: ${parts.map(({ name, count }) => `${count} ${name}`).join(", ")}`}
			className={cn(
				"flex w-[82px] gap-1 max-[68.8rem]:mt-[3px] md:w-[104px] min-[68.8rem]:w-[clamp(118px,17vw,220px)]",
				className,
			)}
		>
			{parts.map(({ name, count, look }) =>
				count ? (
					<i
						key={name}
						className={cn(
							"min-w-2.5 basis-0 border-b-3 pb-[3px] font-semibold text-[12px] text-ink not-italic leading-[1.2] md:pb-[5px] md:text-[14px]",
							look,
						)}
						style={{ flexGrow: count }}
					>
						{count}
					</i>
				) : null,
			)}
		</span>
	);
}
