import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

const hero = "text-[36px] leading-[1.1] tracking-[-.028em] md:text-[58px]";
const large = "text-[31px] leading-[1.1] tracking-[-.028em] md:text-[38px]";

const headingVariants = cva(
	"min-w-0 font-heading font-medium text-balance wrap-break-word",
	{
		variants: {
			size: {
				hero,
				headline: [hero, "lg:text-[64px]"],
				section: [large, "lg:text-[46px]"],
				lg: large,
				md: "text-[21px] leading-[1.3] tracking-[-.018em]",
			},
		},
	},
);

/** `level` sets the place in the outline. `size` only changes the look. */
function Heading({
	level = 2,
	size = level === 1 ? "lg" : "md",
	className,
	...props
}: React.ComponentProps<"h2"> &
	VariantProps<typeof headingVariants> & { level?: 1 | 2 | 3 | 4 }) {
	const Comp = `h${level}` as const;
	return (
		<Comp
			data-slot="heading"
			className={cn(headingVariants({ size }), className)}
			{...props}
		/>
	);
}

export { Heading, headingVariants };
