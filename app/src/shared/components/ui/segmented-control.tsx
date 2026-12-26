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

const variants = {
	default: {
		group: "grid auto-cols-fr grid-flow-col gap-0.5 rounded-lg bg-tint p-[3px]",
		option:
			"min-h-[42px] min-w-0 place-content-center px-1 text-center leading-tight hover:not-has-checked:bg-ink/8 has-checked:font-semibold",
	},
	/** The label over a figure, on a coloured surface. An option that has no room moves to the next line. The options have one quiet colour when chosen. */
	detailed: {
		group: "flex flex-wrap gap-1.5 md:gap-2",
		option:
			"min-w-fit flex-1 basis-0 content-start py-2 pr-1 pl-[9px] text-left hover:not-has-checked:bg-ink/4 has-checked:bg-ink/8 md:min-w-[122px] md:px-3.5 md:py-2.5",
	},
};

type SegmentedOption<Value extends string> = {
	value: Value;
	label: React.ReactNode;
	/** A small picture before the label. Only in the `detailed` variant. */
	leading?: React.ReactNode;
	/** The second line. Only in the `detailed` variant. */
	detail?: React.ReactNode;
	disabled?: boolean;
	/** Colour when chosen. Only in the default variant. */
	tone?: keyof typeof tones;
};

/** One choice out of a few short ones. Real radio buttons: arrow keys move the choice. */
function SegmentedControl<Value extends string>({
	options,
	value,
	onValueChange,
	name,
	variant = "default",
	className,
	...props
}: Omit<React.ComponentProps<"fieldset">, "children" | "onChange"> & {
	options: readonly SegmentedOption<Value>[];
	value: Value;
	onValueChange: (value: Value) => void;
	name?: string;
	variant?: keyof typeof variants;
}) {
	const id = React.useId();
	return (
		<fieldset
			data-slot="segmented-control"
			className={cn("min-w-0", variants[variant].group, className)}
			{...props}
		>
			{options.map((option) => (
				<label
					key={option.value}
					className={cn(
						"relative grid cursor-pointer rounded-[6px] has-focus-visible:z-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-brand-blue has-disabled:cursor-not-allowed has-disabled:opacity-45",
						variants[variant].option,
						variant === "default" && tones[option.tone ?? "ink"],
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
					{variant === "detailed" ? (
						<>
							<span className="flex min-w-0 items-center gap-1.5 font-semibold">
								{option.leading}
								<span className="truncate">{option.label}</span>
							</span>{" "}
							<span className="whitespace-nowrap font-heading text-[17px] leading-[1.35] font-medium tracking-[-.02em] md:text-[21px]">
								{option.detail}
							</span>
						</>
					) : (
						option.label
					)}
				</label>
			))}
		</fieldset>
	);
}

export { SegmentedControl, type SegmentedOption };
