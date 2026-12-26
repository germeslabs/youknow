import type * as React from "react";

import { cn } from "@/lib/utils";

function formatDuration(seconds: number) {
	const total = Math.max(0, Math.floor(seconds));
	const pad = (value: number) => String(value).padStart(2, "0");
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor(total / 60) % 60;
	const rest = `${pad(minutes)}:${pad(total % 60)}`;
	return hours > 0 ? `${hours}:${rest}` : rest;
}

/** Time left. It has no clock: the caller passes the seconds again as they pass. */
function Countdown({
	seconds,
	className,
	...props
}: Omit<React.ComponentProps<"time">, "children" | "dateTime"> & {
	seconds: number;
}) {
	return (
		<time
			data-slot="countdown"
			dateTime={`PT${Math.max(0, Math.floor(seconds))}S`}
			className={cn("whitespace-nowrap tabular-nums", className)}
			{...props}
		>
			{formatDuration(seconds)}
		</time>
	);
}

export { Countdown, formatDuration };
