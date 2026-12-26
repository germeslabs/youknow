import type * as React from "react";

import { cn } from "@/lib/utils";

/** Shared look of the text field and the select. 16 px text keeps iOS from zooming in. */
const fieldClass =
	"h-[42px] w-full min-w-0 rounded-lg border-[1.5px] border-line bg-white px-3 text-base text-ink transition-colors placeholder:text-ink-soft placeholder:opacity-100 hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-bad";

function Input({ className, ...props }: React.ComponentProps<"input">) {
	return (
		<input data-slot="input" className={cn(fieldClass, className)} {...props} />
	);
}

export { fieldClass, Input };
