"use client";

import type * as React from "react";

import { DisplayText } from "@/components/ui/display-text";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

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
			<output aria-live="polite">
				<DisplayText>{format(value)}</DisplayText>
			</output>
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
