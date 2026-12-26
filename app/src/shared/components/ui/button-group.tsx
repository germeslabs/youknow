import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

const buttonGroupVariants = cva("flex min-w-0 items-center", {
	variants: {
		variant: {
			default: "flex-wrap gap-2.5",
			segmented:
				"gap-0.5 rounded-[8px] bg-[#e6ecea] p-[3px] *:min-w-0 *:flex-1 *:px-1",
		},
	},
	defaultVariants: { variant: "default" },
});

function ButtonGroup({
	className,
	variant = "default",
	...props
}: React.ComponentProps<"fieldset"> &
	VariantProps<typeof buttonGroupVariants> & { "aria-label": string }) {
	return (
		<fieldset
			data-slot="button-group"
			data-variant={variant}
			className={cn(buttonGroupVariants({ variant }), className)}
			{...props}
		/>
	);
}

export { ButtonGroup, buttonGroupVariants };
