import type * as React from "react";

import { Button } from "@/components/ui/button";

const iconSizes = {
	default: "icon",
	xs: "icon-xs",
	sm: "icon-sm",
	lg: "icon-lg",
} as const;

function IconButton({
	size = "default",
	variant = "ghost",
	...props
}: Omit<React.ComponentProps<typeof Button>, "size" | "fullWidth"> & {
	"aria-label": string;
	size?: keyof typeof iconSizes;
}) {
	return (
		<Button
			data-slot="icon-button"
			size={iconSizes[size]}
			variant={variant}
			{...props}
		/>
	);
}

export { IconButton };
