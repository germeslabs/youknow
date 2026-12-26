import type * as React from "react";

import { cn } from "@/lib/utils";

/** Facts about one thing: the name on the left, the value on the right. A long name wraps before an amount does. */
function KeyValueList({
	items,
	className,
	...props
}: Omit<React.ComponentProps<"dl">, "children"> & {
	items: readonly { label: string; value: React.ReactNode }[];
}) {
	return (
		<dl
			data-slot="key-value-list"
			className={cn("grid min-w-0 gap-2.5", className)}
			{...props}
		>
			{items.map(({ label, value }) => (
				<div key={label} className="flex min-w-0 justify-between gap-4">
					<dt className="min-w-0 text-ink-soft">{label}</dt>
					<dd className="min-w-1/2 text-right font-semibold wrap-anywhere">
						{value}
					</dd>
				</div>
			))}
		</dl>
	);
}

export { KeyValueList };
