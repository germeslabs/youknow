import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

const displayTextVariants = cva(
	"min-w-0 font-heading font-medium lining-nums tabular-nums wrap-break-word",
	{
		variants: {
			size: {
				sm: "text-[21px] leading-tight tracking-[-.018em]",
				default: "text-[23px] leading-tight tracking-[-.02em] md:text-[27px]",
				lg: "text-[40px] leading-[1.05] tracking-[-.028em] md:text-[48px]",
			},
			tone: { default: "", good: "text-good", bad: "text-bad" },
		},
		defaultVariants: { size: "default", tone: "default" },
	},
);

/** Amounts and other figures. Digits share one width, so columns line up. */
function DisplayText({
	size,
	tone,
	className,
	...props
}: React.ComponentProps<"span"> & VariantProps<typeof displayTextVariants>) {
	return (
		<span
			data-slot="display-text"
			className={cn(displayTextVariants({ size, tone }), className)}
			{...props}
		/>
	);
}

export { DisplayText, displayTextVariants };
