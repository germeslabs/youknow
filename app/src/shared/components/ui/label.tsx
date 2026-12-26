import { Label as LabelPrimitive } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

function Label({
	className,
	...props
}: React.ComponentProps<typeof LabelPrimitive.Root>) {
	return (
		<LabelPrimitive.Root
			data-slot="label"
			className={cn(
				"flex min-w-0 items-center gap-2 text-base leading-snug font-semibold select-none group-data-[disabled=true]:cursor-not-allowed group-data-[disabled=true]:opacity-45 peer-disabled:cursor-not-allowed peer-disabled:opacity-45",
				className,
			)}
			{...props}
		/>
	);
}

export { Label };
