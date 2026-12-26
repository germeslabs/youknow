"use client";

import type * as React from "react";

import { fieldClass } from "@/components/ui/input";
import { useFormReset } from "@/lib/use-form-reset";
import { cn } from "@/lib/utils";

function NativeSelect({
	className,
	ref,
	...props
}: React.ComponentProps<"select">) {
	const { value } = props;
	const own = useFormReset(ref, (select) => {
		if (value === undefined) return;
		const chosen = [value].flat().map(String);
		for (const option of select.options) {
			const isChosen = chosen.includes(option.value);
			// Changing the default can move the current choice of a select that was just reset.
			option.defaultSelected = isChosen;
			option.selected = isChosen;
		}
	});
	return (
		<select
			data-slot="native-select"
			className={cn(fieldClass, "cursor-pointer", className)}
			{...props}
			ref={own}
		/>
	);
}

export { NativeSelect };
