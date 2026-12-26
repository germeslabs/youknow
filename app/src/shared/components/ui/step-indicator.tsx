import type * as React from "react";

import { cn } from "@/lib/utils";

/** Where a person is in a short flow. `current` counts from 1. */
function StepIndicator({
	current,
	total,
	label = `Step ${current} of ${total}`,
	hideLabel = false,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "children"> & {
	current: number;
	total: number;
	label?: string;
	/** Keep the text for screen readers only, as in a dialog. */
	hideLabel?: boolean;
}) {
	return (
		<div
			data-slot="step-indicator"
			className={cn("grid min-w-0 gap-2.5", className)}
			{...props}
		>
			<p className={hideLabel ? "sr-only" : "text-sm text-ink-soft"}>{label}</p>
			<div aria-hidden="true" className="flex gap-1.5">
				{Array.from({ length: total }, (_, index) => index + 1).map((step) => (
					<span
						key={step}
						data-done={step <= current}
						className="h-1 flex-1 rounded-[2px] bg-line data-[done=true]:bg-ink"
					/>
				))}
			</div>
		</div>
	);
}

export { StepIndicator };
