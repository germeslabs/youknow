"use client";

import * as React from "react";

import { DisplayText, displayTextVariants } from "@/components/ui/display-text";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

/**
 * The number as text. While the text is not a number inside the limits, the value stays as it was. On leaving,
 * a number outside goes to the nearest limit and anything else goes back to the value.
 */
function TypedNumber({
	value,
	onValueChange,
	min,
	max,
	label,
}: {
	value: number;
	onValueChange: (value: number) => void;
	min: number;
	max: number;
	label: string;
}) {
	const [draft, setDraft] = React.useState<string>();
	const typed = /^\d+$/.test(draft ?? "") ? Number(draft) : undefined;
	const isValid = typed !== undefined && typed >= min && typed <= max;
	return (
		<input
			inputMode="numeric"
			autoComplete="off"
			aria-label={label}
			aria-invalid={draft !== undefined && !isValid ? true : undefined}
			value={draft ?? value}
			onChange={(event) => {
				const text = event.target.value.trim();
				setDraft(text);
				const next = /^\d+$/.test(text) ? Number(text) : Number.NaN;
				if (next >= min && next <= max) onValueChange(next);
			}}
			onBlur={() => {
				if (typed !== undefined && !isValid) {
					onValueChange(Math.min(max, Math.max(min, typed)));
				}
				setDraft(undefined);
			}}
			className={cn(
				displayTextVariants(),
				"h-12 w-full min-w-0 rounded-[6px] bg-transparent text-center focus-visible:outline-2 focus-visible:outline-brand-blue aria-invalid:text-bad",
			)}
		/>
	);
}

/**
 * A small whole quantity between two limits. With `name` the form sends the number. When a limit moves past
 * the value, the caller corrects the value: the stepper changes it only after a press.
 */
function NumberStepper({
	value,
	onValueChange,
	min = 1,
	max,
	step = 1,
	decreaseLabel = "Decrease",
	increaseLabel = "Increase",
	format = String,
	inputLabel,
	name,
	className,
	...props
}: Omit<React.ComponentProps<"fieldset">, "children"> & {
	value: number;
	onValueChange: (value: number) => void;
	min?: number;
	max: number;
	step?: number;
	decreaseLabel?: string;
	increaseLabel?: string;
	format?: (value: number) => string;
	/** Makes the number a text field with this name, so it can also be typed. */
	inputLabel?: string;
}) {
	const atMin = value <= min;
	const atMax = value >= max;
	const change = (next: number) => {
		const limited = Math.min(max, Math.max(min, next));
		if (limited !== value) onValueChange(limited);
	};
	// At a limit the button is only marked as disabled: a truly disabled one would lose the keyboard focus.
	const atLimit = "aria-disabled:cursor-not-allowed aria-disabled:opacity-45";
	return (
		<fieldset
			data-slot="number-stepper"
			className={cn(
				"grid min-w-0 grid-cols-[48px_minmax(0,1fr)_48px] items-center gap-2 text-center",
				className,
			)}
			{...props}
		>
			<IconButton
				variant="secondary"
				aria-label={decreaseLabel}
				aria-disabled={atMin}
				className={atLimit}
				onClick={() => atMin || change(value - step)}
			>
				<Icon name="minus" />
			</IconButton>
			{name ? <input type="hidden" name={name} value={value} /> : null}
			{inputLabel ? (
				<div className="min-w-0">
					<TypedNumber
						label={inputLabel}
						value={value}
						onValueChange={onValueChange}
						min={min}
						max={max}
					/>
					<output aria-live="polite" className="sr-only">
						{format(value)}
					</output>
				</div>
			) : (
				<output aria-live="polite">
					<DisplayText>{format(value)}</DisplayText>
				</output>
			)}
			<IconButton
				variant="secondary"
				aria-label={increaseLabel}
				aria-disabled={atMax}
				className={atLimit}
				onClick={() => atMax || change(value + step)}
			>
				<Icon name="plus" />
			</IconButton>
		</fieldset>
	);
}

export { NumberStepper };
