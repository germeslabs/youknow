import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
	"inline-flex w-fit max-w-full items-center gap-1 rounded-[4px] px-[7px] py-0.5 text-xs font-semibold text-ink [&_svg]:size-3.5 [&_svg]:shrink-0",
	{
		variants: {
			tone: {
				mint: "bg-mint",
				neutral: "bg-tint",
				sand: "bg-sand",
				lilac: "bg-lilac",
				coral: "bg-coral",
				good: "bg-good text-white",
				bad: "bg-bad text-white",
			},
		},
		defaultVariants: { tone: "mint" },
	},
);

/** A status in words. The colour only repeats what the words say. */
function Badge({
	tone,
	className,
	...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
	return (
		<span
			data-slot="badge"
			className={cn(badgeVariants({ tone }), className)}
			{...props}
		/>
	);
}

export { Badge, badgeVariants };
