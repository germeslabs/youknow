import type * as React from "react";

import { cn } from "@/lib/utils";

/** How much of something has passed or is filled. */
function ProgressBar({
	value,
	max = 100,
	label,
	valueText,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "children"> & {
	value: number;
	max?: number;
	label: string;
	/** What a screen reader says instead of a percentage. */
	valueText?: string;
}) {
	const limited = Math.min(max, Math.max(0, value));
	return (
		<div
			data-slot="progress-bar"
			role="progressbar"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={max}
			aria-valuenow={limited}
			aria-valuetext={valueText}
			className={cn(
				"h-2 min-w-0 overflow-hidden rounded-[4px] bg-tint",
				className,
			)}
			{...props}
		>
			<div
				className="h-full bg-brand-blue"
				style={{ width: `${max > 0 ? (limited / max) * 100 : 0}%` }}
			/>
		</div>
	);
}

export { ProgressBar };
