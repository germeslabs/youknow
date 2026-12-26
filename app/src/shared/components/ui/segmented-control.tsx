"use client";

import * as React from "react";

import { keepDefaultChecked } from "@/lib/use-form-reset";
import { cn } from "@/lib/utils";

const tones = {
	ink: "has-checked:bg-ink has-checked:text-white",
	sand: "has-checked:bg-sand",
	lilac: "has-checked:bg-lilac",
	mint: "has-checked:bg-mint-strong",
};

type SegmentedOption<Value extends string> = {
	value: Value;
	label: React.ReactNode;
	disabled?: boolean;
	/** Colour when chosen. */
	tone?: keyof typeof tones;
};

/** One choice out of a few short ones. Real radio buttons: arrow keys move the choice. */
function SegmentedControl<Value extends string>({
	options,
	value,
	onValueChange,
	name,
	className,
	...props
}: Omit<React.ComponentProps<"fieldset">, "children" | "onChange"> & {
	options: readonly SegmentedOption<Value>[];
	value: Value;
	onValueChange: (value: Value) => void;
	name?: string;
}) {
	const id = React.useId();
	return (
		<fieldset
			data-slot="segmented-control"
			className={cn(
				"grid min-w-0 auto-cols-fr grid-flow-col gap-0.5 rounded-lg bg-tint p-[3px]",
				className,
			)}
			{...props}
		>
			{options.map((option) => (
				<label
					key={option.value}
					className={cn(
						"relative grid min-h-[42px] min-w-0 cursor-pointer place-content-center rounded-[6px] px-1 text-center leading-tight hover:not-has-checked:bg-ink/8 has-checked:font-semibold has-focus-visible:z-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-brand-blue has-disabled:cursor-not-allowed has-disabled:opacity-45",
						tones[option.tone ?? "ink"],
					)}
				>
					<input
						ref={keepDefaultChecked(option.value === value)}
						type="radio"
						className="sr-only"
						name={name ?? id}
						value={option.value}
						checked={option.value === value}
						disabled={option.disabled}
						onChange={() => onValueChange(option.value)}
					/>
					{option.label}
				</label>
			))}
		</fieldset>
	);
}

export { SegmentedControl, type SegmentedOption };
