import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

/** Shared by the header, sections and footer, including pages with full-width backgrounds. */
const pageWidth =
	"mx-auto w-[calc(100%-40px)] md:w-[calc(100%-80px)] max-w-[1200px]";

const containerVariants = cva(
	[pageWidth, "grid min-w-0 content-start gap-7 *:min-w-0 md:gap-8"],
	{
		variants: {
			width: { default: "", narrow: "max-w-[600px]" },
			layout: {
				single: "grid-cols-[minmax(0,1fr)]",
				// The second child is the side panel. On a phone everything follows the order of the markup. The last
				// row takes the extra height of a tall panel, so that the third part stays right under the first.
				aside:
					"grid-cols-[minmax(0,1fr)] items-start md:grid-cols-[minmax(0,1fr)_300px] md:gap-x-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-x-12 md:has-[>:nth-child(3)]:grid-rows-[auto_1fr] md:[&:has(>:nth-child(3))>:nth-child(2)]:row-span-2",
			},
		},
		defaultVariants: { width: "default", layout: "single" },
	},
);

/**
 * Page width and columns. With `layout="aside"` pass the main part, the side panel and, if needed, a third
 * part that belongs under the main one. On a phone the panel then sits between the two.
 * Without a panel use the single layout: the third part would move into its column.
 */
function Container({
	width,
	layout,
	className,
	...props
}: React.ComponentProps<"div"> & VariantProps<typeof containerVariants>) {
	return (
		<div
			data-slot="container"
			className={cn(containerVariants({ width, layout }), className)}
			{...props}
		/>
	);
}

export { Container, containerVariants, pageWidth };
