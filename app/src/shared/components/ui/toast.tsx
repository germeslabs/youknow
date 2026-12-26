"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A short note that leaves by itself, such as "Copied". Keep it mounted and pass the text when there is
 * something to say: a screen reader only hears changes inside a region that is already on the page.
 * Errors and anything to act on belong in an `Alert`.
 */
function Toast({
	children,
	onDismiss,
	duration = 5000,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "role"> & {
	/** Called when the time is over. Clear `children` in it. */
	onDismiss: () => void;
	duration?: number;
}) {
	const dismiss = React.useEffectEvent(onDismiss);
	const [held, setHeld] = React.useState(false);

	// Every new text gets its full time, also after the pointer rested on it.
	React.useEffect(() => {
		if (!children || held) return;
		const timer = window.setTimeout(() => dismiss(), duration);
		return () => window.clearTimeout(timer);
	}, [children, duration, held]);

	return (
		<div
			data-slot="toast"
			role="status"
			className={cn(
				"fixed top-[72px] left-1/2 z-20 w-max max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-lg bg-ink px-5 py-3 font-medium text-white wrap-break-word empty:invisible empty:p-0 md:top-[84px]",
				className,
			)}
			onPointerEnter={() => setHeld(true)}
			onPointerLeave={() => setHeld(false)}
			{...props}
		>
			{children}
		</div>
	);
}

export { Toast };
