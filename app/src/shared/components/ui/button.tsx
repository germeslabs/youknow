import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import * as React from "react";

import { cn } from "@/lib/utils";

const primary = "bg-[#17174a] text-white hover:bg-[#34346a]";
const hover = "hover:bg-[#17174a]/8 aria-expanded:bg-[#17174a]/8";

const buttonVariants = cva(
	"group/button inline-flex max-w-full cursor-pointer select-none items-center justify-center gap-2.5 rounded-[6px] border-[1.5px] border-transparent text-base font-medium text-[#17174a] transition-colors focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#2b34b5] active:not-disabled:translate-y-px disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-[#b5331a] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[22px]",
	{
		variants: {
			variant: {
				default: primary,
				primary,
				outline: cn("border-[#17174a]", hover),
				secondary: cn("border-[#d3dbd9] bg-white", hover),
				ghost: cn(
					hover,
					"aria-pressed:bg-[#17174a] aria-pressed:text-white aria-pressed:font-semibold",
				),
				destructive: "bg-[#b5331a] text-white hover:bg-[#902914]",
				link: "underline underline-offset-3 hover:text-[#2b34b5]",
			},
			size: {
				default: "min-h-12 px-5",
				xs: "min-h-8 gap-1 px-2 text-sm [&_svg:not([class*='size-'])]:size-4",
				sm: "min-h-[42px] gap-2 px-3.5",
				lg: "min-h-14 px-6",
				icon: "size-12",
				"icon-xs": "size-8 [&_svg:not([class*='size-'])]:size-4",
				"icon-sm": "size-[42px]",
				"icon-lg": "size-14",
			},
			fullWidth: { true: "w-full" },
		},
		compoundVariants: [{ variant: "link", className: "px-0" }],
		defaultVariants: { variant: "primary", size: "default" },
	},
);

/**
 * With `asChild` the only child, usually a link, becomes the button. A link cannot be disabled, so a disabled
 * one is replaced by a disabled button with the same content: no address, no focus, no click.
 */
function Button({
	className,
	variant = "primary",
	size = "default",
	fullWidth,
	asChild = false,
	type,
	disabled,
	children,
	...props
}: React.ComponentProps<"button"> &
	VariantProps<typeof buttonVariants> & {
		asChild?: boolean;
	}) {
	const link =
		asChild && React.isValidElement<React.PropsWithChildren>(children)
			? children
			: undefined;
	const isSlot = asChild && !disabled;
	const Comp = isSlot ? Slot.Root : "button";

	return (
		<Comp
			data-slot="button"
			data-variant={variant}
			data-size={size}
			type={isSlot ? undefined : (type ?? "button")}
			disabled={disabled}
			className={cn(buttonVariants({ variant, size, fullWidth }), className)}
			{...props}
		>
			{link && disabled ? link.props.children : children}
		</Comp>
	);
}

export { Button, buttonVariants };
