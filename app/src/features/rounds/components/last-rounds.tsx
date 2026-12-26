import { cn } from "@/lib/utils";
import type { CallCount } from "../domain/calls";

/** So many rounds show how a seller does lately. */
export const LAST_ROUNDS = 10;

/** How a round went. The three colours differ in lightness, so they also work without the colour. */
export const roundResults = [
	{ name: "all right", legend: "All coins right", look: "bg-good text-white" },
	{ name: "partly right", legend: "Some right", look: "bg-partly" },
	{ name: "all wrong", legend: "All wrong", look: "bg-wrong" },
] as const;

/** How the last rounds with a call went, as one bar that nobody has to count. */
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
				"flex h-10 w-[clamp(118px,15vw,190px)] gap-0.5 overflow-hidden rounded-[6px] leading-10 max-md:mt-[5px] max-md:h-[18px] max-md:w-[92px] max-md:gap-px max-md:leading-[18px]",
				className,
			)}
		>
			{parts.map(({ name, count, look }) =>
				count ? (
					<i
						key={name}
						className={cn(
							"basis-0 text-center font-semibold text-[12px] not-italic md:text-[15px]",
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
