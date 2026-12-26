import { useId } from "react";
import { DisplayText } from "@/components/ui/display-text";
import { Slider } from "@/components/ui/slider";
import { saleLimits } from "../domain/sale";

/** How sure the seller is, in percent. Below the lowest value a forecast counts as no firm opinion. */
export function ConfidenceSlider({
	coin,
	value,
	onChange,
}: {
	coin: string;
	value: number;
	onChange: (value: number) => void;
}) {
	const id = useId();
	const { min, max } = saleLimits.sure;
	return (
		<div className="grid min-w-0 gap-1">
			<div className="flex items-baseline justify-between gap-4">
				<label htmlFor={id}>
					How sure are you? <span className="sr-only">{coin}</span>
				</label>
				<DisplayText aria-hidden="true">{value}%</DisplayText>
			</div>
			<Slider
				id={id}
				min={min}
				max={max}
				value={value}
				aria-valuetext={`${value}% sure`}
				onChange={(event) => onChange(Number(event.target.value))}
			/>
			<div
				aria-hidden="true"
				className="flex justify-between gap-4 text-sm text-ink"
			>
				<span>A little</span>
				<span>Very sure</span>
			</div>
		</div>
	);
}
