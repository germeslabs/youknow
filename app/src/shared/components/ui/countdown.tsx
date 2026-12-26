import type * as React from "react";

import { cn } from "@/lib/utils";

type DurationFormat = "default" | "compact";

/** 01:05 and 1:00:00, or in the compact format 1:05 and 60:00: all the minutes without a zero in front. */
function formatDuration(seconds: number, format: DurationFormat = "default") {
	const total = Math.max(0, Math.floor(seconds));
	const pad = (value: number) => String(value).padStart(2, "0");
	if (format === "compact")
		return `${Math.floor(total / 60)}:${pad(total % 60)}`;
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor(total / 60) % 60;
	const rest = `${pad(minutes)}:${pad(total % 60)}`;
	return hours > 0 ? `${hours}:${rest}` : rest;
}

/** Time left. It has no clock: the caller passes the seconds again as they pass. */
function Countdown({
	seconds,
	format,
	className,
	...props
}: Omit<React.ComponentProps<"time">, "children" | "dateTime"> & {
	seconds: number;
	format?: DurationFormat;
}) {
	return (
		<time
			data-slot="countdown"
			dateTime={`PT${Math.max(0, Math.floor(seconds))}S`}
			className={cn(
				"whitespace-nowrap",
				// Digits of one width also widen the colon, which looks like a gap inside a sentence.
				format !== "compact" && "tabular-nums",
				className,
			)}
			{...props}
		>
			{formatDuration(seconds, format)}
		</time>
	);
}

export { Countdown, formatDuration };
