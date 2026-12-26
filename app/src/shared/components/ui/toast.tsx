"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A short note at the bottom of the screen, above the phone menu, that leaves by itself, such as "Copied". Keep it mounted and pass the text when there is
 * something to say: a screen reader only hears changes inside a region that is already on the page.
 * Errors and anything to act on belong in an `Alert`.
 */
function Toast({
	children,
	noteId,
	onDismiss,
	duration = 5000,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "role"> & {
	/** A new value for every note. Without it the same text twice in a row counts as one note. */
	noteId?: React.Key;
	/** Called when the time is over. Clear `children` in it. */
	onDismiss: () => void;
	duration?: number;
}) {
	const dismiss = React.useEffectEvent(onDismiss);
	const [held, setHeld] = React.useState(false);

	// Every new note gets its full time, also after the pointer rested on it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new note restarts the time, also with the same text.
	React.useEffect(() => {
		if (!children || held) return;
		const timer = window.setTimeout(() => dismiss(), duration);
		return () => window.clearTimeout(timer);
	}, [noteId, children, duration, held]);

	return (
		// Empty, it only loses its size: `invisible` would take the region away from screen readers.
		<div
			data-slot="toast"
			role="status"
			className={cn(
				"fixed bottom-[calc(88px+env(safe-area-inset-bottom))] left-1/2 z-20 w-max max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-lg bg-ink px-5 py-3 font-medium text-white wrap-break-word empty:pointer-events-none empty:bg-transparent empty:p-0 md:bottom-8",
				className,
			)}
			onPointerEnter={() => setHeld(true)}
			onPointerLeave={() => setHeld(false)}
			{...props}
		>
			{/* A new key puts the text in again, so the same words are read again. */}
			<React.Fragment key={noteId}>{children}</React.Fragment>
		</div>
	);
}

export { Toast };
