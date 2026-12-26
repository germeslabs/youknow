import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

const textVariants = cva("min-w-0 wrap-break-word", {
	variants: {
		size: {
			sm: "text-sm",
			detail: "text-[15px]",
			lead: "text-base md:text-[17px]",
			default: "text-base",
			lg: "text-[17px]",
		},
		tone: {
			default: "",
			muted: "text-ink-soft",
			good: "text-good",
			bad: "text-bad",
		},
		strong: { true: "font-semibold" },
	},
	defaultVariants: { size: "default", tone: "default" },
});

/** Body copy. Renders a paragraph; pass `asChild` for a span or a list item. */
function Text({
	size,
	tone,
	strong,
	asChild = false,
	className,
	...props
}: React.ComponentProps<"p"> &
	VariantProps<typeof textVariants> & { asChild?: boolean }) {
	const Comp = asChild ? Slot.Root : "p";
	return (
		<Comp
			data-slot="text"
			className={cn(textVariants({ size, tone, strong }), className)}
			{...props}
		/>
	);
}

export { Text, textVariants };
