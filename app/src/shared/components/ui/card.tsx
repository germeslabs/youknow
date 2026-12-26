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
				/** Paper that lies on the coloured top of a page: a result and its chart. */
				paper:
					"rounded-[12px] border-0 bg-paper-mint drop-shadow-[0_6px_16px_rgb(10_14_50/.07)]",
			},
			size: {
				default: "gap-4 p-[18px] md:p-[22px]",
				roomy: "gap-4 p-4 md:p-7",
				sm: "gap-3 px-4 py-3.5",
				/** The content sets its own distances. */
				summary: "px-4 py-5 md:px-8 md:py-[30px]",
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
