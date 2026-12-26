import type * as React from "react";

import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/** Questions with hidden answers. The browser's own disclosure: it works before the scripts load. */
function Accordion({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="accordion"
			className={cn("min-w-0 border-t border-line", className)}
			{...props}
		/>
	);
}

/** Items with the same `name` close each other. */
function AccordionItem({
	title,
	className,
	children,
	...props
}: Omit<React.ComponentProps<"details">, "title"> & {
	title: React.ReactNode;
}) {
	return (
		<details
			data-slot="accordion-item"
			className={cn("group/details min-w-0 border-b border-line", className)}
			{...props}
		>
			<summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-[6px] font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue [&::-webkit-details-marker]:hidden">
				<span className="min-w-0">{title}</span>
				<Icon
					name="chevron-down"
					className="shrink-0 group-open/details:rotate-180"
				/>
			</summary>
			<div className="grid gap-3 pb-5">{children}</div>
		</details>
	);
}

export { Accordion, AccordionItem };
