"use client";

import * as React from "react";

import { keepDefaultChecked } from "@/lib/use-form-reset";
import { cn } from "@/lib/utils";

const ChoiceContext = React.createContext<{
	name: string;
	value: string | undefined;
	onValueChange: (value: string) => void;
} | null>(null);

/** One choice out of several cards. Set the columns with `className`. */
function ChoiceGroup({
	value,
	onValueChange,
	name,
	className,
	...props
}: Omit<React.ComponentProps<"fieldset">, "onChange"> & {
	/** Leave out while nothing is chosen. */
	value?: string;
	onValueChange: (value: string) => void;
	name?: string;
}) {
	const id = React.useId();
	return (
		<ChoiceContext value={{ name: name ?? id, value, onValueChange }}>
			<fieldset
				data-slot="choice-group"
				className={cn("grid min-w-0 gap-2.5", className)}
				{...props}
			/>
		</ChoiceContext>
	);
}

function ChoiceCard({
	value,
	hint,
	disabled,
	className,
	children,
	...props
}: Omit<React.ComponentProps<"label">, "htmlFor"> & {
	value: string;
	hint?: React.ReactNode;
	disabled?: boolean;
}) {
	const group = React.use(ChoiceContext);
	const id = React.useId();
	if (!group) throw new Error("ChoiceCard needs a ChoiceGroup around it");
	return (
		<label
			data-slot="choice-card"
			className={cn(
				"relative grid min-h-[52px] min-w-0 cursor-pointer place-content-center justify-items-center rounded-lg border-[1.5px] border-line bg-white p-2 text-center leading-tight font-medium hover:border-ink has-checked:border-ink has-checked:bg-mint has-checked:inset-ring has-checked:inset-ring-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-brand-blue has-disabled:cursor-not-allowed has-disabled:border-line has-disabled:opacity-45",
				className,
			)}
			{...props}
		>
			<input
				ref={keepDefaultChecked(group.value === value)}
				type="radio"
				className="sr-only"
				name={group.name}
				value={value}
				checked={group.value === value}
				disabled={disabled}
				aria-labelledby={`${id}-label`}
				aria-describedby={hint ? `${id}-hint` : undefined}
				onChange={() => group.onValueChange(value)}
			/>
			<span id={`${id}-label`}>{children}</span>
			{hint ? (
				<span id={`${id}-hint`} className="text-sm font-normal text-ink-soft">
					{hint}
				</span>
			) : null}
		</label>
	);
}

export { ChoiceCard, ChoiceGroup };
