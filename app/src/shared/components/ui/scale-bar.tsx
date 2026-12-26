import type * as React from "react";

import { cn } from "@/lib/utils";

type ComparisonBarProps = Omit<React.ComponentProps<"div">, "children"> & {
	/** What is measured. Only a screen reader hears it. */
	label: string;
	/** Null when nothing was measured. Zero is a result. */
	value: number | null;
	/** The end of the scale. Without one there is no share, so the value counts as missing. */
	max: number;
	/** The value as text, already rounded and with its unit. */
	valueText: string;
	/** Stands in place of a missing value. */
	missingText?: string;
};

type Benchmark = {
	value: number;
	/** Follows "above", "level with" or "below" in the text for a screen reader. */
	label: string;
};

type RankingBarProps = ComparisonBarProps & { benchmark: Benchmark };

/** Where the colours of ranked bars end, in percent of the scale. */
const COLOURS_END = 66;

const percentOf = (value: number, max: number) =>
	Math.min(100, Math.max(0, (value / max) * 100));

function standingOf(value: number, benchmark: number) {
	if (value === benchmark) return "level with";
	return value > benchmark ? "above" : "below";
}

/** One value on a scale. With a benchmark only a value above it gets the colours. */
function ScaleBar({
	label,
	value,
	max,
	valueText,
	missingText = "No data",
	benchmark,
	fillClassName,
	className,
	...props
}: ComparisonBarProps & { benchmark?: Benchmark; fillClassName: string }) {
	const percent =
		value !== null && Number.isFinite(value) && max > 0
			? percentOf(value, max)
			: null;
	const standing =
		value !== null && percent !== null && benchmark
			? standingOf(value, benchmark.value)
			: null;
	const mark = benchmark ? `${percentOf(benchmark.value, max)}%` : undefined;
	const text = percent === null ? missingText : valueText;
	return (
		<div
			role="img"
			aria-label={`${label}: ${text}${standing ? `, ${standing} ${benchmark?.label}` : ""}`}
			className={cn(
				"relative flex min-w-0 items-center",
				className,
				percent === null && "bg-transparent",
			)}
			{...props}
		>
			{percent === null ? (
				<span
					className="pr-1 text-[13px] leading-tight text-ink-soft"
					// The text stays clear of the dotted line.
					style={{ maxWidth: mark }}
				>
					{missingText}
				</span>
			) : (
				<span
					data-slot="scale-bar-fill"
					className={cn(
						"[mask:linear-gradient(black,black)_right/2.25px_100%_no-repeat,repeating-linear-gradient(135deg,rgb(0_0_0/0.6)_0_1px,transparent_1px_5.6px)]",
						standing === null || standing === "above"
							? "bg-[#c8607a] bg-[linear-gradient(90deg,#2b34b5,#c8607a)] bg-no-repeat"
							: "bg-[#7f86a8]",
						fillClassName,
					)}
					style={{
						width: `${percent}%`,
						// The colours of ranked bars stand at the same place in every row.
						...(standing === "above" && {
							backgroundSize: `${(COLOURS_END / Math.max(1, percent)) * 100}% 100%`,
						}),
					}}
				/>
			)}
			{mark ? (
				<span
					data-slot="scale-bar-benchmark"
					className="absolute inset-y-0 border-l-[1.5px] border-dotted border-ink"
					style={{ left: mark }}
				/>
			) : null}
		</div>
	);
}

/**
 * A value against a benchmark. The dotted line has the height of the row, so rows that touch each other make one line.
 * Give every row the same column for the bar.
 */
function RankingBar({ className, ...props }: RankingBarProps) {
	return (
		<ScaleBar
			data-slot="ranking-bar"
			className={cn("self-stretch", className)}
			fillClassName="h-6 md:h-[30px]"
			{...props}
		/>
	);
}

/** How often something happened. The whole track is every time it could. */
function ComparisonBar({ className, ...props }: ComparisonBarProps) {
	return (
		<ScaleBar
			data-slot="comparison-bar"
			className={cn("h-[18px] bg-ink/6", className)}
			fillClassName="h-full"
			{...props}
		/>
	);
}

export { ComparisonBar, RankingBar };
