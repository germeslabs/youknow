import type * as React from "react";

import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Needs an `aria-label` or a `FormField` around it. `className` goes to the wrapper. */
function SearchInput({
	className,
	...props
}: Omit<React.ComponentProps<typeof Input>, "type">) {
	return (
		<span data-slot="search-input" className={cn("relative block", className)}>
			<Icon
				name="search"
				className="pointer-events-none absolute top-2.5 left-3 text-ink-soft"
			/>
			<Input {...props} type="search" className="pl-[42px]" />
		</span>
	);
}

export { SearchInput };
