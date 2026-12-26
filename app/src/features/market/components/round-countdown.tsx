"use client";

import { useSyncExternalStore } from "react";
import { Countdown } from "@/components/ui/countdown";

function everySecond(onTick: () => void) {
	const timer = window.setInterval(onTick, 1000);
	return () => window.clearInterval(timer);
}

/**
 * Time left until a moment. It keeps the clock inside, so only these digits render every second, not the page
 * around them. It is not a live region: a screen reader reads it when it gets there and never every second.
 */
export function RoundCountdown({
	until,
	className,
}: {
	/** Unix seconds. */
	until: number;
	className?: string;
}) {
	const seconds = useSyncExternalStore(
		everySecond,
		() => Math.max(0, until - Math.floor(Date.now() / 1000)),
		// The server does not know when the page is shown. An empty place keeps the line from jumping.
		() => null,
	);
	return seconds === null ? (
		<span className="invisible tabular-nums">00:00</span>
	) : (
		<Countdown seconds={seconds} className={className} />
	);
}
