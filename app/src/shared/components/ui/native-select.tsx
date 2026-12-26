import type * as React from "react";

import { fieldClass } from "@/components/ui/input";
import { cn } from "@/lib/utils";

function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
	return (
		<select
			data-slot="native-select"
			className={cn(fieldClass, "cursor-pointer", className)}
			{...props}
		/>
	);
}

export { NativeSelect };
