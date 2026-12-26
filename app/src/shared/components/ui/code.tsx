import type * as React from "react";

import { cn } from "@/lib/utils";

/** Addresses, hashes and snippets. Breaks anywhere: an address has no spaces. */
function Code({ className, ...props }: React.ComponentProps<"code">) {
	return (
		<code
			data-slot="code"
			className={cn("min-w-0 font-mono text-sm wrap-anywhere", className)}
			{...props}
		/>
	);
}

export { Code };
