import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

const navItemVariants = cva(
	"relative flex min-w-0 items-center focus-visible:outline-2 focus-visible:outline-brand-blue aria-[current=page]:font-semibold",
	{
		variants: {
			variant: {
				/** In the header, one line of text. */
				inline:
					"min-h-11 gap-2 rounded-[6px] decoration-2 underline-offset-8 hover:underline focus-visible:outline-offset-3 aria-[current=page]:underline",
				/** In `BottomNavigation`, the icon above the text. */
				stacked:
					"min-h-[62px] flex-col justify-center gap-[3px] px-0.5 text-center text-[13px] leading-tight text-ink-soft focus-visible:-outline-offset-2 aria-[current=page]:text-ink aria-[current=page]:before:absolute aria-[current=page]:before:-top-px aria-[current=page]:before:h-[3px] aria-[current=page]:before:w-11 aria-[current=page]:before:rounded-b-[3px] aria-[current=page]:before:bg-ink",
				/** In a compact `BottomNavigation`, text alone. */
				compact:
					"min-h-14 justify-center px-1 text-center decoration-2 underline-offset-8 hover:underline focus-visible:-outline-offset-2 aria-[current=page]:underline",
			},
		},
		defaultVariants: { variant: "inline" },
	},
);

/** A link to a section of the site. It knows no routes: pass `href`, or the router's link with `asChild`. */
function NavItem({
	variant = "inline",
	current = false,
	icon,
	badge,
	asChild = false,
	className,
	children,
	...props
}: React.ComponentProps<"a"> &
	VariantProps<typeof navItemVariants> & {
		current?: boolean;
		icon?: React.ReactNode;
		/** A short count with its own text for screen readers. */
		badge?: React.ReactNode;
		asChild?: boolean;
	}) {
	const Comp = asChild ? Slot.Root : "a";
	return (
		<Comp
			data-slot="nav-item"
			data-variant={variant}
			aria-current={current ? "page" : undefined}
			className={cn(navItemVariants({ variant }), className)}
			{...props}
		>
			{icon}
			<Slot.Slottable>{children}</Slot.Slottable>
			{badge ? (
				// The space separates the count from the name for screen readers.
				<>
					{" "}
					<span
						className={cn(
							variant === "stacked" &&
								"absolute top-[5px] left-[calc(50%+6px)]",
						)}
					>
						{badge}
					</span>
				</>
			) : null}
		</Comp>
	);
}

export { NavItem, navItemVariants };
