"use client";

import * as React from "react";

import { Icon } from "@/components/ui/icon";
import { useFormReset } from "@/lib/use-form-reset";
import { cn } from "@/lib/utils";

/** A checkbox with its label. The whole row can be pressed. */
function Checkbox({
	className,
	children,
	hint,
	ref,
	...props
}: Omit<React.ComponentProps<"input">, "type"> & {
	children: React.ReactNode;
	hint?: React.ReactNode;
}) {
	const id = React.useId();
	const { checked } = props;
	const own = useFormReset(ref, (input) => {
		if (checked !== undefined) input.defaultChecked = checked;
	});
	return (
		<label
			data-slot="checkbox"
			className={cn(
				"grid min-h-[42px] cursor-pointer grid-cols-[22px_minmax(0,1fr)] items-center gap-3 py-2 has-disabled:cursor-not-allowed has-disabled:opacity-45",
				className,
			)}
		>
			<span className="relative size-[22px]">
				<input
					aria-labelledby={`${id}-label`}
					aria-describedby={hint ? `${id}-hint` : undefined}
					{...props}
					ref={own}
					type="checkbox"
					className="peer size-full cursor-[inherit] appearance-none rounded-[5px] border-[1.5px] border-ink bg-white checked:bg-ink focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue aria-invalid:border-bad"
				/>
				<Icon
					name="check"
					strokeWidth="3"
					className="pointer-events-none invisible absolute inset-1 size-3.5 text-white peer-checked:visible"
				/>
			</span>
			<span className="grid">
				<span id={`${id}-label`}>{children}</span>
				{hint ? (
					<span id={`${id}-hint`} className="text-sm text-ink-soft">
						{hint}
					</span>
				) : null}
			</span>
		</label>
	);
}

export { Checkbox };
