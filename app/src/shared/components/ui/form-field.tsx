import { Slot } from "radix-ui";
import * as React from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * Label, hint and error of one control. The control is the only child and gets its name, description and
 * state from here. It works for single fields and for groups such as `SegmentedControl`.
 */
function FormField({
	label,
	aside,
	hint,
	error,
	disabled,
	className,
	children,
	...props
}: React.ComponentProps<"div"> & {
	label: React.ReactNode;
	/** Short text on the right of the label, such as the allowed range. */
	aside?: React.ReactNode;
	hint?: React.ReactNode;
	error?: React.ReactNode;
	disabled?: boolean;
	children: React.ReactElement;
}) {
	const id = React.useId();
	const describedBy = [
		aside && `${id}-aside`,
		hint && `${id}-hint`,
		error && `${id}-error`,
	].filter(Boolean);
	const control = {
		id,
		disabled,
		"aria-labelledby": `${id}-label`,
		"aria-describedby": describedBy.join(" ") || undefined,
		"aria-invalid": error ? true : undefined,
	};
	return (
		<div
			data-slot="form-field"
			data-disabled={disabled}
			className={cn("group grid min-w-0 gap-2", className)}
			{...props}
		>
			<div className="flex items-baseline justify-between gap-4">
				<Label id={`${id}-label`} htmlFor={id}>
					{label}
				</Label>
				{aside ? (
					<span id={`${id}-aside`} className="text-sm text-ink-soft">
						{aside}
					</span>
				) : null}
			</div>
			<Slot.Root {...control}>{children}</Slot.Root>
			{hint ? (
				<p id={`${id}-hint`} className="text-sm text-ink-soft">
					{hint}
				</p>
			) : null}
			{error ? (
				<p id={`${id}-error`} className="font-medium text-bad">
					{error}
				</p>
			) : null}
		</div>
	);
}

export { FormField };
