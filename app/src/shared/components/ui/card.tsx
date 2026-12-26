import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

const cardVariants = cva(
	"grid min-w-0 grid-cols-[minmax(0,1fr)] content-start rounded-lg border text-ink wrap-break-word *:min-w-0",
	{
		variants: {
			tone: {
				default: "border-line bg-white",
				/** An offer or a hint next to the main content. */
				highlight: "border-[#b5dfd0] bg-mint",
				/** A group of facts inside another card. */
				quiet: "border-line bg-ground",
			},
			size: {
				default: "gap-4 p-[18px] md:p-[22px]",
				roomy: "gap-4 p-4 md:p-7",
				sm: "gap-3 px-4 py-3.5",
			},
		},
		defaultVariants: { tone: "default", size: "default" },
	},
);

/** A surface. Pass `asChild` to make it a section, a list item or a form. Titles come from `SectionHeader`. */
function Card({
	tone,
	size,
	asChild = false,
	className,
	...props
}: React.ComponentProps<"div"> &
	VariantProps<typeof cardVariants> & { asChild?: boolean }) {
	const Comp = asChild ? Slot.Root : "div";
	return (
		<Comp
			data-slot="card"
			className={cn(cardVariants({ tone, size }), className)}
			{...props}
		/>
	);
}

export { Card, cardVariants };
