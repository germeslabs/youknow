import type * as React from "react";

import { Icon } from "@/components/ui/icon";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";

/** The browser's own select, so phones show their own picker. `className` goes to the wrapper. */
function Select({
	className,
	...props
}: React.ComponentProps<typeof NativeSelect>) {
	return (
		<span data-slot="select" className={cn("relative block", className)}>
			<NativeSelect className="appearance-none pr-10" {...props} />
			<Icon
				name="chevron-down"
				className="pointer-events-none absolute top-2.5 right-3"
			/>
		</span>
	);
}

export { Select };
