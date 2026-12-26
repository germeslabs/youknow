import type * as React from "react";

import { cn } from "@/lib/utils";

/** Facts about one thing: the name on the left, the value on the right. A long name wraps before an amount does. */
function KeyValueList({
	items,
	layout = "facts",
	renderLabel,
	className,
	...props
}: Omit<React.ComponentProps<"dl">, "children"> & {
	layout?: "facts" | "rows";
	renderLabel?: (label: string) => React.ReactNode;
	items: readonly { label: string; value: React.ReactNode }[];
}) {
	return (
		<dl
			data-slot="key-value-list"
			className={cn("grid min-w-0", layout === "facts" && "gap-2.5", className)}
			{...props}
		>
			{items.map(({ label, value }) => (
				<div
					key={label}
					className={
						layout === "rows"
							? "grid grid-cols-[124px_minmax(0,1fr)] items-baseline gap-3 border-t border-line py-2.5 text-[15px] first:border-t-0 last:pb-0 md:grid-cols-[170px_minmax(0,1fr)]"
							: "flex min-w-0 justify-between gap-4"
					}
				>
					<dt className={layout === "rows" ? "wrap-anywhere" : "text-ink-soft"}>
						{renderLabel ? renderLabel(label) : label}
					</dt>
					<dd
						className={
							layout === "rows"
								? "text-ink-soft wrap-anywhere"
								: "min-w-1/2 text-right font-semibold wrap-anywhere"
						}
					>
						{value}
					</dd>
				</div>
			))}
		</dl>
	);
}

export { KeyValueList };
