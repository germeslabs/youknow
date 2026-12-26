import type * as React from "react";

import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const focus =
	"cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue disabled:cursor-not-allowed disabled:opacity-45";

/** A quick filter that is on or off. */
function Chip({
	pressed,
	className,
	...props
}: Omit<React.ComponentProps<"button">, "type"> & { pressed: boolean }) {
	return (
		<button
			data-slot="chip"
			{...props}
			type="button"
			aria-pressed={pressed}
			className={cn(
				focus,
				"min-h-10 max-w-full rounded-lg border-[1.5px] border-line bg-white px-3.5 text-ink hover:border-ink aria-pressed:border-ink aria-pressed:bg-mint aria-pressed:font-semibold",
				className,
			)}
		/>
	);
}

/** A filter in use. Pressing it takes the filter away. */
function FilterChip({
	children,
	onRemove,
	removeLabel = "Remove filter:",
	className,
	...props
}: Omit<React.ComponentProps<"button">, "type" | "onClick"> & {
	onRemove: () => void;
	removeLabel?: string;
}) {
	return (
		<button
			data-slot="filter-chip"
			{...props}
			type="button"
			onClick={onRemove}
			className={cn(
				focus,
				"inline-flex min-h-[30px] max-w-full items-center gap-1.5 rounded-[6px] bg-mint pr-2 pl-2.5 text-left text-sm text-ink hover:bg-mint-strong",
				className,
			)}
		>
			<span className="sr-only">{removeLabel}</span>{" "}
			<span className="min-w-0 wrap-break-word">{children}</span>
			<Icon name="close" strokeWidth="2.5" className="size-3 shrink-0" />
		</button>
	);
}

export { Chip, FilterChip };
