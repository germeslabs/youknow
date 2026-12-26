import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

const displayTextVariants = cva(
	"font-heading font-medium lining-nums tabular-nums",
	{
		variants: {
			size: {
				amount:
					"normal-nums text-[32px] leading-none tracking-[-.04em] md:text-[40px]",
				coupon:
					"normal-nums text-[22px] leading-[1.1] tracking-[-.04em] lg:text-[34px]",
				percent:
					"normal-nums text-[50px] leading-none font-semibold tracking-[-.04em] md:text-[68px]",
				sm: "text-[21px] leading-tight tracking-[-.018em]",
				default: "text-[23px] leading-tight tracking-[-.02em] md:text-[27px]",
				/** The one number that a summary starts with. Only a number wider than the screen breaks. */
				summary:
					"text-[46px] leading-none tracking-[-.035em] wrap-break-word md:text-[58px]",
				lg: "text-[40px] leading-[1.05] tracking-[-.028em] md:text-[48px]",
			},
			tone: { default: "", good: "text-good", bad: "text-bad" },
		},
		defaultVariants: { size: "default", tone: "default" },
	},
);

/**
 * Amounts and other figures. A number does not break inside its digits, except a `summary` wider than its card: next to it the label has to wrap.
 * Digits have almost the same width (the zero is slightly narrower at this weight).
 */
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
